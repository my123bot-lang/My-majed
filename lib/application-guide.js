/**
 * فيديو خطوات التقديم الإلكتروني — يُرسل بعد رابط التقديم.
 * Interakt وMeta يحتاجان رابطاً عاماً؛ واتساب ويب المحلي يرسل الملف مباشرة.
 */
const fs = require("fs");
const path = require("path");

const FILE_NAME = "electronic-application-steps.mp4";
const PUBLIC_PATH = `/media/${FILE_NAME}`;
const CAPTION = "خطوات التقديم الإلكتروني";
const MIME_TYPE = "video/mp4";

function guideFilePath() {
  return path.join(__dirname, "..", "public", "media", FILE_NAME);
}

function publicBaseUrl() {
  const raw = String(
    process.env.PUBLIC_BASE_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      process.env.CLOUD_PUBLIC_URL ||
      ""
  ).trim();
  return raw.replace(/\/$/, "");
}

function guidePublicUrl() {
  const base = publicBaseUrl();
  if (!base) return "";
  return `${base}${PUBLIC_PATH}`;
}

function getApplicationGuide() {
  const filePath = guideFilePath();
  if (!fs.existsSync(filePath)) return null;
  return {
    kind: "video",
    filePath,
    fileName: FILE_NAME,
    mimeType: MIME_TYPE,
    caption: CAPTION,
    publicPath: PUBLIC_PATH,
    publicUrl: guidePublicUrl(),
  };
}

module.exports = {
  FILE_NAME,
  PUBLIC_PATH,
  CAPTION,
  MIME_TYPE,
  guideFilePath,
  publicBaseUrl,
  guidePublicUrl,
  getApplicationGuide,
};
