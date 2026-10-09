/** Example sketches for process 1 (Initialize sketch). */
export const EXAMPLES: { title: string; code: string }[] = [
  {
    title: 'Bouncing circles',
    code: `let count = 12; // number of circles
let speed = 2.5; // movement speed
let radius = 24; // circle radius
let balls = [];

function setup() {
  createCanvas(400, 400);
  for (let i = 0; i < 40; i++) {
    balls.push({ x: random(width), y: random(height), a: random(TWO_PI) });
  }
  noStroke();
}

function draw() {
  background(245);
  for (let i = 0; i < count; i++) {
    const b = balls[i];
    b.x += cos(b.a) * speed;
    b.y += sin(b.a) * speed;
    if (b.x < radius || b.x > width - radius) b.a = PI - b.a;
    if (b.y < radius || b.y > height - radius) b.a = -b.a;
    b.x = constrain(b.x, radius, width - radius);
    b.y = constrain(b.y, radius, height - radius);
    fill(40, 90, 200, 180);
    circle(b.x, b.y, radius * 2);
  }
}
`,
  },
  {
    title: 'Rotating grid',
    code: `let cells = 8; // squares per row
let rotationSpeed = 0.02; // radians per frame
let gap = 0.7; // square size relative to cell

function setup() {
  createCanvas(400, 400);
  rectMode(CENTER);
}

function draw() {
  background(20);
  const s = width / cells;
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      push();
      translate(i * s + s / 2, j * s + s / 2);
      rotate(frameCount * rotationSpeed + (i + j) * 0.3);
      fill(255, 120 + i * 15, 80 + j * 20);
      noStroke();
      rect(0, 0, s * gap, s * gap);
      pop();
    }
  }
}
`,
  },
  {
    title: 'Noise landscape',
    code: `let layers = 5; // number of hill layers
let roughness = 0.008; // noise scale
let drift = 0.003; // scrolling speed

function setup() {
  createCanvas(400, 400);
  noStroke();
}

function draw() {
  background(250, 220, 170);
  for (let l = 0; l < layers; l++) {
    const t = l / max(1, layers - 1);
    fill(lerpColor(color(120, 140, 180), color(30, 40, 60), t));
    beginShape();
    vertex(0, height);
    for (let x = 0; x <= width; x += 4) {
      const n = noise(x * roughness, l * 10, frameCount * drift);
      vertex(x, height * (0.3 + t * 0.5) + n * 120 - 60);
    }
    vertex(width, height);
    endShape(CLOSE);
  }
}
`,
  },
];

export const BLANK_SKETCH = `function setup() {
  createCanvas(400, 400);
}

function draw() {
  background(230);
}
`;
