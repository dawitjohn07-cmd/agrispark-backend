class AppError extends Error {
  constructor(message, statusCode = 500, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

const errorHandler = (err, req, res, _next) => {
  const statusCode = Number(err.statusCode || err.status || 500);
  const safeStatusCode = Number.isInteger(statusCode) && statusCode >= 400 ? statusCode : 500;

  const response = {
    error: safeStatusCode >= 500 ? 'Internal server error' : err.message || 'Request failed',
  };

  if (safeStatusCode < 500 && err.details) {
    response.details = err.details;
  }

  if (safeStatusCode >= 500) {
    console.error('[Unhandled Error]', {
      path: req.originalUrl,
      method: req.method,
      message: err.message,
      stack: err.stack,
    });
  }

  res.status(safeStatusCode).json(response);
};

module.exports = {
  AppError,
  asyncHandler,
  errorHandler,
};
