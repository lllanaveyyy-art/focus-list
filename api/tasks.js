"use strict";

const {createClerkClient} = require("@clerk/backend");
const allowedHosts = new Set([
  "focus-list-rho.vercel.app",
  "vfokuse.vercel.app",
  "fokusy.vercel.app"
]);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const field = "focusPlannerTasksV1";
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const good = (task,id) => isObject(task) && uuid.test(id) && task.id === id &&
  typeof task.text === "string" && task.text.trim() && task.text.length <= 160 &&
  typeof task.done === "boolean" && typeof task.high === "boolean" &&
  Number.isSafeInteger(task.created) && task.created >= 0 &&
  (task.rank === undefined || (Number.isSafeInteger(task.rank) && task.rank >= 0)) &&
  (task.archived === undefined || typeof task.archived === "boolean") &&
  (task.kind === undefined || (task.kind === "list" && task.text.length <= 48 && !task.done && !task.high)) &&
  (task.description == null || (task.kind !== "list" && typeof task.description === "string" && task.description.length <= 300)) &&
  (task.listId == null || (typeof task.listId === "string" && uuid.test(task.listId)));
const respond = (res,user,lists) => {
  const list = user.privateMetadata?.[field];
  const tasks = isObject(list) ? Object.entries(list).filter(([id,t]) => good(t,id) && (lists || t.kind !== "list")).map(([,t]) => t) : [];
  return res.status(200).json({userId:user.id,tasks});
};

module.exports = async function tasksHandler(req,res) {
  res.setHeader("Cache-Control","private, no-store, max-age=0");
  res.setHeader("X-Content-Type-Options","nosniff");
  if (!["GET","PATCH"].includes(req.method)) {
    res.setHeader("Allow","GET, PATCH");
    return res.status(405).json({error:"method_not_allowed"});
  }
  const host = req.headers.host;
  if (!allowedHosts.has(host)) return res.status(403).json({error:"unrecognized_site"});
  const origin = "https://" + host;
  const authorization = req.headers.authorization;
  if (typeof authorization !== "string" || !/^Bearer [A-Za-z0-9_.-]{20,8192}$/.test(authorization)) {
    return res.status(401).json({error:"sign_in_required"});
  }
  const secretKey = process.env.CLERK_SECRET_KEY;
  const publishableKey = process.env.CLERK_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!secretKey || !publishableKey) return res.status(503).json({error:"sync_not_configured"});
  const clerk = createClerkClient({secretKey,publishableKey});
  let auth;
  try {
    const request = new Request(origin + "/api/tasks",{headers:{authorization}});
    const state = await clerk.authenticateRequest(request,{authorizedParties:[origin],acceptsToken:"session_token"});
    auth = state.toAuth();
  } catch { return res.status(401).json({error:"invalid_session"}); }
  if (!auth?.userId || !auth.sessionId) return res.status(401).json({error:"sign_in_required"});

  try {
    const lists = req.query?.lists === "1";
    if (req.method === "GET") return respond(res,await clerk.users.getUser(auth.userId),lists);
    if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
      return res.status(415).json({error:"expect_json"});
    }
    const input = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const entries = isObject(input?.changes) ? Object.entries(input.changes) : [];
    if (!entries.length || entries.length > 40 || entries.some(([id,t]) => !uuid.test(id) || (t !== null && !good(t,id)))) {
      return res.status(400).json({error:"invalid_changes"});
    }
    const clean = Object.fromEntries(entries.map(([id,t]) => [id,t === null ? null :
      {id,text:t.text,done:t.done,high:t.high,created:t.created,archived:t.archived === true ? true : null,
        ...(t.kind !== "list" && Object.hasOwn(t,"description") ? {description:t.description || null} : {}),
        ...(Number.isSafeInteger(t.rank) ? {rank:t.rank} : {}),
        ...(lists && t.kind === "list" ? {kind:"list"} : {}),
        ...(lists && "listId" in t ? {listId:t.listId} : {})}]));
    const owner = await clerk.users.getUser(auth.userId);
    const prior = isObject(owner.privateMetadata?.[field]) ? owner.privateMetadata[field] : {};
    const projected = {...prior};
    for (const [id,t] of Object.entries(clean)) projected[id] = t === null ? null : {...prior[id],...t};
    for (const [id,t] of Object.entries(projected)) {
      if (t === null) delete projected[id];
      else {
        if (t.archived === null) delete t.archived;
        if (t.listId === null) delete t.listId;
        if (t.description === null) delete t.description;
      }
    }
    const bytes = Buffer.byteLength(JSON.stringify({...owner.privateMetadata,[field]:projected}),"utf8");
    if (bytes > 7400 && entries.some(([,t]) => t !== null)) return res.status(413).json({error:"list_full"});
    return respond(res,await clerk.users.updateUserMetadata(auth.userId,{privateMetadata:{[field]:clean}}),lists);
  } catch (error) {
    if (error instanceof SyntaxError) return res.status(400).json({error:"invalid_json"});
    if (error?.status === 429) return res.status(429).json({error:"retry_later"});
    if (error?.status === 422 && error?.errors?.some(e => /metadata.*(size|large|limit)/i.test(e.code ?? ""))) {
      return res.status(413).json({error:"list_full"});
    }
    return res.status(503).json({error:"sync_unavailable"});
  }
};
