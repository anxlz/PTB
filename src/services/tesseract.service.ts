import { Injectable, Logger } from "@nestjs/common";
import { createWorker, PSM } from "tesseract.js";
import { createCanvas, loadImage } from "canvas";

@Injectable()
export class TesseractService {
  private logger = new Logger(TesseractService.name);

  async extractTextFromImageUrl(imageUrl: string): Promise<string> {
    try {
      this.logger.log(`Processing OCR for image: ${imageUrl}`);
      
      // Preprocess image for better OCR accuracy
      const preprocessedImage = await this.preprocessImage(imageUrl);
      
      const worker = await createWorker('eng');
      
      // Configure Tesseract for better accuracy
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:.,/-() ',
      });
      
      const { data: { text } } = await worker.recognize(preprocessedImage);
      await worker.terminate();
      
      this.logger.log(`OCR completed, extracted ${text.length} characters`);
      return text || "";
    } catch (err) {
      this.logger.error("Tesseract OCR failed", err);
      return "";
    }
  }

  private async preprocessImage(imageUrl: string): Promise<Buffer> {
    try {
      const image = await loadImage(imageUrl);
      const canvas = createCanvas(image.width, image.height);
      const ctx = canvas.getContext('2d');
      
      // Draw original image
      ctx.drawImage(image, 0, 0);
      
      // Get image data for processing
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      
      // Convert to grayscale and increase contrast
      for (let i = 0; i < data.length; i += 4) {
        const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        
        // Apply contrast enhancement and thresholding
        const enhanced = gray > 128 ? 255 : 0;
        
        data[i] = enhanced;     // R
        data[i + 1] = enhanced; // G
        data[i + 2] = enhanced; // B
      }
      
      ctx.putImageData(imageData, 0, 0);
      
      return canvas.toBuffer('image/png');
    } catch (err) {
      this.logger.error("Image preprocessing failed, using original", err);
      // If preprocessing fails, return the original URL
      return imageUrl as any;
    }
  }
}
