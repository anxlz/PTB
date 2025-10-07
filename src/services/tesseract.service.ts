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
      
      // Upscale image 2x for better OCR accuracy
      const scale = 2;
      const scaledWidth = image.width * scale;
      const scaledHeight = image.height * scale;
      const canvas = createCanvas(scaledWidth, scaledHeight);
      const ctx = canvas.getContext('2d');
      
      // Draw upscaled image with smoothing
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(image, 0, 0, scaledWidth, scaledHeight);
      
      // Get image data for processing
      const imageData = ctx.getImageData(0, 0, scaledWidth, scaledHeight);
      const data = imageData.data;
      
      // Step 1: Convert to grayscale
      const grayData = new Uint8ClampedArray(scaledWidth * scaledHeight);
      for (let i = 0; i < data.length; i += 4) {
        const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        grayData[i / 4] = gray;
      }
      
      // Step 2: Apply noise reduction (simple median filter on 3x3 window)
      const denoised = new Uint8ClampedArray(grayData.length);
      for (let y = 1; y < scaledHeight - 1; y++) {
        for (let x = 1; x < scaledWidth - 1; x++) {
          const neighbors = [];
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              neighbors.push(grayData[(y + dy) * scaledWidth + (x + dx)]);
            }
          }
          neighbors.sort((a, b) => a - b);
          denoised[y * scaledWidth + x] = neighbors[4]; // median
        }
      }
      
      // Step 3: Apply adaptive thresholding (local threshold)
      const windowSize = 15;
      const C = 10; // constant to subtract from mean
      
      for (let y = 0; y < scaledHeight; y++) {
        for (let x = 0; x < scaledWidth; x++) {
          const idx = y * scaledWidth + x;
          
          // Calculate local mean in window
          let sum = 0;
          let count = 0;
          for (let dy = -windowSize; dy <= windowSize; dy++) {
            for (let dx = -windowSize; dx <= windowSize; dx++) {
              const ny = y + dy;
              const nx = x + dx;
              if (ny >= 0 && ny < scaledHeight && nx >= 0 && nx < scaledWidth) {
                sum += denoised[ny * scaledWidth + nx];
                count++;
              }
            }
          }
          const threshold = sum / count - C;
          
          // Apply threshold
          const pixelIdx = idx * 4;
          const value = denoised[idx] > threshold ? 255 : 0;
          data[pixelIdx] = value;     // R
          data[pixelIdx + 1] = value; // G
          data[pixelIdx + 2] = value; // B
        }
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
