export class ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };

  static ok<T>(data: T, message?: string): ApiResponse<T> {
    return { success: true, data, message };
  }

  static fail(error: string): ApiResponse<never> {
    return { success: false, error };
  }
}
