/** Structured error thrown by the centralized @aura/ai gateway and workflow runtime. */
export class AiGatewayError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AiGatewayError';
    this.statusCode = statusCode;
    this.code = code;
  }
}
