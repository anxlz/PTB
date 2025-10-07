import { Injectable, Logger } from "@nestjs/common";
import { createWorker } from "tesseract.js";

@Injectable()
export class TesseractService {
  private logger = new Logger(TesseractService.name);

  async extractTextFromImageUrl(imageUrl: string): Promise<string> {
    try {
      this.logger.log(`Processing OCR for image: ${imageUrl}`);
      
      const worker = await createWorker('eng');
      const { data: { text } } = await worker.recognize(imageUrl);
      await worker.terminate();
      
      this.logger.log(`OCR completed, extracted ${text.length} characters`);
      return text || "";
    } catch (err) {
      this.logger.error("Tesseract OCR failed", err);
      return "";
    }
  }
}
