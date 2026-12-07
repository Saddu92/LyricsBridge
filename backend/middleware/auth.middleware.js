import { timingSafeEqual } from "node:crypto";

export function authenticateRequest(req, res, next) {
  const expectedToken = process.env.BACKEND_ACCESS_TOKEN;

  if (!expectedToken) {
    return res.status(503).json({
      success: false,
      error: "Authentication not configured"
    });
  }

  const authorization = req.headers.authorization || "";

  const receivedToken = authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  const received = Buffer.from(receivedToken);
  const expected = Buffer.from(expectedToken);

  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    return res.status(401).json({
      success: false,
      error: "Unauthorized access"
    });
  }

  next();
}