import { resolve } from 'node:path';
export const DATA = resolve(process.env.HAI_DATA ?? 'data');
export const SCENE_DIR = `${DATA}/scene`;
export const IMG_DIR = `${DATA}/assets/img`;
