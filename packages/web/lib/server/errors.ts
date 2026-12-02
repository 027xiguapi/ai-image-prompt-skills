/** 用户系统与钱包共用的错误类型：带 HTTP 状态码，接口层直接转成响应 */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "UserError";
    this.status = status;
  }
}
