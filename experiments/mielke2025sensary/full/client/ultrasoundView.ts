// Displays ultrasound_image_1 (simulated from robot_pose_1) in the sidebar and on the virtual monitor.
import { renderUltrasound, US_HEIGHT, US_WIDTH } from '../shared/ultrasoundSim';
import type { Pose } from '../shared/types';

export class UltrasoundView {
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private last = 0;

  constructor(readonly canvas: HTMLCanvasElement, private onFrame: () => void) {
    canvas.width = US_WIDTH;
    canvas.height = US_HEIGHT;
    this.ctx = canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(US_WIDTH, US_HEIGHT);
  }

  /** ~15 frames per second. */
  update(pose: Pose, contactForce: number, now: number) {
    if (now - this.last < 66) return;
    this.last = now;
    renderUltrasound(pose, contactForce, this.img.data, now / 1000);
    this.ctx.putImageData(this.img, 0, 0);
    this.onFrame();
  }
}
