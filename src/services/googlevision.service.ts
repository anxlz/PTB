import { Injectable, Logger } from "@nestjs/common";
import { ImageAnnotatorClient } from "@google-cloud/vision";

@Injectable()
export class GoogleVisionService {
  private logger = new Logger(GoogleVisionService.name);
  private client: ImageAnnotatorClient | null = null;

  constructor() {
    this.initializeClient();
  }

  private initializeClient() {
    try {
      if (process.env.GOOGLE_CLOUD_API_KEY) {
        this.client = new ImageAnnotatorClient({
          apiKey: process.env.GOOGLE_CLOUD_API_KEY,
        });
        this.logger.log("Google Cloud Vision client initialized successfully with API key");
      } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        this.client = new ImageAnnotatorClient();
        this.logger.log("Google Cloud Vision client initialized successfully with service account");
      } else {
        this.logger.warn("Google Cloud Vision credentials not found. Using Tesseract instead.");
      }
    } catch (err) {
      this.logger.error("Failed to initialize Google Cloud Vision client", err);
    }
  }

  async extractTextFromImageUrl(imageUrl: string): Promise<string> {
    try {
      if (!this.client) {
        throw new Error("Google Cloud Vision client not initialized");
      }

      this.logger.log(`Processing OCR with Google Cloud Vision for image: ${imageUrl}`);

      const request = {
        image: {
          source: {
            imageUri: imageUrl,
          },
        },
        features: [
          {
            type: "TEXT_DETECTION" as const,
          },
        ],
        imageContext: {
          languageHints: ["en"],
        },
      };

      const [result] = await this.client.annotateImage(request);
      
      if (result.textAnnotations && result.textAnnotations.length > 0) {
        const fullText = result.textAnnotations[0].description || "";
        this.logger.log(`Google Cloud Vision OCR completed, extracted ${fullText.length} characters`);
        return fullText;
      }

      this.logger.warn("No text detected in image");
      return "";
    } catch (err) {
      this.logger.error("Google Cloud Vision OCR failed", err);
      throw err;
    }
  }

  isAvailable(): boolean {
    return this.client !== null;
  }
}
