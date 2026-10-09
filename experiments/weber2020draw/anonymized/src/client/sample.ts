/** A procedurally drawn sample scene so the app can be tried without an image file. */
export function makeSample(): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = 384;
  c.height = 288;
  const ctx = c.getContext("2d")!;
  const sky = ctx.createLinearGradient(0, 0, 0, 200);
  sky.addColorStop(0, "#7fb3e6");
  sky.addColorStop(1, "#f4d9a8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 384, 288);
  ctx.fillStyle = "#f6c544";
  ctx.beginPath();
  ctx.arc(290, 80, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5c7a5a";
  ctx.beginPath();
  ctx.moveTo(0, 210);
  ctx.lineTo(90, 120);
  ctx.lineTo(170, 200);
  ctx.lineTo(250, 140);
  ctx.lineTo(384, 215);
  ctx.lineTo(384, 288);
  ctx.lineTo(0, 288);
  ctx.fill();
  ctx.fillStyle = "#3d5a3c";
  ctx.fillRect(0, 230, 384, 58);
  ctx.fillStyle = "#b5523b";
  ctx.fillRect(60, 190, 60, 45);
  ctx.fillStyle = "#6b2f22";
  ctx.beginPath();
  ctx.moveTo(52, 192);
  ctx.lineTo(90, 162);
  ctx.lineTo(128, 192);
  ctx.fill();
  return new Promise((r) => c.toBlob((b) => r(b!), "image/png"));
}
