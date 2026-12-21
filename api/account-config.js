"use strict";

module.exports = function accountConfig(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  // Only the public frontend identifier is returned. No server secret is used here.
  const publishableKey = [process.env.CLERK_PUBLISHABLE_KEY, process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY]
    .find(key => typeof key === "string" && /^pk_(test|live)_[A-Za-z0-9+/]+={0,2}$/.test(key)) ?? null;
  return res.status(200).json({ publishableKey });
};
