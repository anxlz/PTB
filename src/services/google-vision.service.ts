import { Injectable, Logger } from "@nestjs/common";
import vision from "@google-cloud/vision";
import * as path from "path";
import * as fs from "fs";

@Injectable()
export class GoogleVisionService {
  private logger = new Logger(GoogleVisionService.name);
  private client: any;

  constructor() {
    // Check for credentials file or use environment variable
    const credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || 
                           path.join(process.cwd(), 'credentials', 'google-cloud-key.json');
    
    if (fs.existsSync(credentialsPath)) {
      this.logger.log(`Using Google Cloud credentials from: ${credentialsPath}`);
      this.client = new vision.ImageAnnotatorClient({
        keyFilename: credentialsPath
      });
    } else {
      this.logger.warn('No credentials found, attempting default auth');
      this.client = new vision.ImageAnnotatorClient();
    }
  }

  async extractTextFromImageUrl(imageUrl: string): Promise<string> {
    try {
      const [result] = await this.client.textDetection(imageUrl);
      const detections = result.textAnnotations;
      if (!detections || detections.length === 0) return "";
      return detections[0].description || "";
    } catch (err) {
      this.logger.error("Vision OCR failed", err);
      return "";
    }
  }
}
