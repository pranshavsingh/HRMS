import multer from "multer";
import logger from "../utils/logger.js";

export class AppError extends Error {
  constructor(message, statusCode, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export function errorHandler(err, req, res, next) {
  // Handle Multer upload limits (e.g. 5MB exceeded)
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "File size exceeds the allowed limit of 5MB." });
    }
    return res.status(400).json({ error: `File upload error: ${err.message}` });
  }

  // Handle DB pool backpressure (mysql2 queueLimit reached)
  if (err.message === "Queue limit reached." || err.code === "POOL_ENQUEUELIMIT") {
    logger.warn("Database pool queue limit reached: %s", err.message);
    res.setHeader("Retry-After", "5");
    return res.status(503).json({ error: "Service temporarily busy. Please retry shortly." });
  }

  const statusCode = err.statusCode || 500;
  
  if (statusCode === 500) {
    logger.error("Internal Server Error: %s\nStack: %s", err.message, err.stack);
    return res.status(500).json({ error: "Internal server error" });
  }

  logger.warn("Operational Error (%d): %s", statusCode, err.message);

  // If there are field-specific validation details, return them directly
  if (err.details) {
    return res.status(statusCode).json(err.details);
  }

  return res.status(statusCode).json({ error: err.message });
}
