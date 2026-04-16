import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export interface BirdIdentification {
  commonName: string;
  scientificName: string;
  description: string;
  habitat: string;
  confidence: number;
}

export async function identifyBirdFromImage(base64Image: string): Promise<BirdIdentification> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: {
      parts: [
        { text: "识别这张图片中的鸟类。返回一个 JSON 对象，包含 commonName (中文名), scientificName (学名), description (简短的体型特征描述), 和 habitat (简短的栖息地描述)。请使用中文回答。" },
        { inlineData: { data: base64Image.split(',')[1] || base64Image, mimeType: "image/jpeg" } }
      ]
    },
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          commonName: { type: Type.STRING },
          scientificName: { type: Type.STRING },
          description: { type: Type.STRING },
          habitat: { type: Type.STRING },
          confidence: { type: Type.NUMBER }
        },
        required: ["commonName", "scientificName", "description", "habitat"]
      }
    }
  });

  return JSON.parse(response.text);
}

export async function identifyBirdFromAudio(base64Audio: string, mimeType: string): Promise<BirdIdentification> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: {
      parts: [
        { text: "根据这段音频识别鸟鸣声。返回一个 JSON 对象，包含 commonName (中文名), scientificName (学名), description (特征描述), 和 habitat (栖息地描述)。请使用中文回答。" },
        { inlineData: { data: base64Audio.split(',')[1] || base64Audio, mimeType: mimeType } }
      ]
    },
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          commonName: { type: Type.STRING },
          scientificName: { type: Type.STRING },
          description: { type: Type.STRING },
          habitat: { type: Type.STRING },
          confidence: { type: Type.NUMBER }
        },
        required: ["commonName", "scientificName", "description", "habitat"]
      }
    }
  });

  return JSON.parse(response.text);
}
