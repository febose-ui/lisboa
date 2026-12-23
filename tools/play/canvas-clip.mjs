import { createWriteStream } from "node:fs";
import { finished } from "node:stream/promises";

/** Stream the game framebuffer to disk, excluding all desktop and page UI. */
export async function recordCanvas(page, canvas, file, { fps = 20, bitrate = 1_800_000 } = {}) {
  const recording = createWriteStream(file);
  await page.exposeFunction(
    "writeCanvasClip",
    (bytes) =>
      new Promise((resolve, reject) => {
        recording.write(Buffer.from(bytes, "base64"), (error) =>
          error ? reject(error) : resolve(),
        );
      }),
  );
  await canvas.evaluate(
    (element, { fps, bitrate }) => {
      const feed = element.captureStream(fps);
      const recorder = new MediaRecorder(feed, {
        mimeType: "video/webm;codecs=vp8",
        videoBitsPerSecond: bitrate,
      });
      let written = Promise.resolve();
      recorder.ondataavailable = ({ data }) => {
        written = written.then(async () => {
          if (data.size === 0) return;
          const bytes = new Uint8Array(await data.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 8192)
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          await window.writeCanvasClip(btoa(binary));
        });
      };
      window.stopCanvasClip = () =>
        new Promise((resolve, reject) => {
          recorder.onstop = () => {
            for (const track of feed.getTracks()) track.stop();
            written.then(resolve, reject);
          };
          recorder.stop();
        });
      recorder.start(1500);
    },
    { fps, bitrate },
  );

  return async () => {
    try {
      await page.evaluate(() => window.stopCanvasClip());
    } finally {
      recording.end();
      await finished(recording);
    }
  };
}
