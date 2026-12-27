// 业务错误：带 HTTP 状态码，交由统一错误中间件输出 { error }
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}
