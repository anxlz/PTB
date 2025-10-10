import { Injectable } from "@nestjs/common";

@Injectable()
export class LogsService {
  // Log regular messages
  log(...args: any[]) {
    console.log(...args);
  }

  // Log data in table format for better visualization
  logTable(data: any, columns?: string[]) {
    if (Array.isArray(data) && data.length > 0) {
      console.table(data, columns);
    } else if (typeof data === 'object' && data !== null) {
      console.table(data);
    } else {
      console.log(data);
    }
  }

  // Log error messages
  error(message: string, error?: any) {
    console.error(`❌ ${message}`, error || '');
  }

  // Log success messages
  success(message: string) {
    console.log(`✅ ${message}`);
  }

  // Log warning messages
  warn(message: string) {
    console.warn(`⚠️  ${message}`);
  }

  // Log info messages
  info(message: string) {
    console.info(`ℹ️  ${message}`);
  }
}
