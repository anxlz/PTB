import { Injectable, Logger } from "@nestjs/common";
import vision from "@google-cloud/vision";

@Injectable()
export class GoogleVisionService {
  private logger = new Logger(GoogleVisionService.name);
  private client: any;

  constructor() {
    // requires GOOGLE_APPLICATION_CREDENTIALS env or default auth
    this.client = new vision.ImageAnnotatorClient();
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
