"""The design's `model`: a convolutional generator network fitted to one image.

`GeneratorProvider` is the single swap point for the model actor. It implements the two model
operations in the design:

  [model train]      (image target + mask + generator_n) -> generator_n+1
  [model translate]  generator -> restoration

Any other provider (a remote service, a different architecture) only needs `train` and `translate`.
"""
from __future__ import annotations

import threading
from typing import Callable, Optional

import numpy as np
import torch
import torch.nn as nn


def pick_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def _conv(cin: int, cout: int, stride: int = 1) -> nn.Sequential:
    return nn.Sequential(
        nn.ReflectionPad2d(1),
        nn.Conv2d(cin, cout, 3, stride=stride),
        nn.BatchNorm2d(cout),
        nn.LeakyReLU(0.2, inplace=True),
    )


class SkipGenerator(nn.Module):
    """Encoder-decoder with skip connections (deep-image-prior style)."""

    def __init__(self, in_ch: int = 32, chans=(64, 96, 128, 128, 128), skip: int = 4):
        super().__init__()
        self.downs = nn.ModuleList()
        self.skips = nn.ModuleList()
        self.ups = nn.ModuleList()
        c = in_ch
        for ch in chans:
            self.skips.append(nn.Sequential(nn.Conv2d(c, skip, 1), nn.BatchNorm2d(skip), nn.LeakyReLU(0.2, inplace=True)))
            self.downs.append(nn.Sequential(_conv(c, ch, 2), _conv(ch, ch)))
            c = ch
        for i in reversed(range(len(chans))):
            out = chans[i - 1] if i > 0 else chans[0]
            self.ups.append(nn.Sequential(nn.BatchNorm2d(c + skip), _conv(c + skip, out), _conv(out, out)))
            c = out
        self.head = nn.Sequential(nn.Conv2d(c, 3, 1), nn.Sigmoid())
        self.upsample = nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        skips = []
        for skip, down in zip(self.skips, self.downs):
            skips.append(skip(x))
            x = down(x)
        for up, s in zip(self.ups, reversed(skips)):
            x = self.upsample(x)
            x = up(torch.cat([x, s], dim=1))
        return self.head(x)


class GeneratorState:
    """generator_n: weights, the fixed noise input, and optimizer state for one image."""

    def __init__(self, net: SkipGenerator, z: torch.Tensor, opt: torch.optim.Optimizer, iterations: int = 0):
        self.net = net
        self.z = z
        self.opt = opt
        self.iterations = iterations
        self.version = 0


ProgressFn = Callable[[int, int, float, Optional[np.ndarray]], None]


class GeneratorProvider:
    def __init__(self, device: Optional[torch.device] = None, lr: float = 0.01,
                 reg_noise_std: float = 1.0 / 30, preview_every: int = 25):
        self.device = device or pick_device()
        self.lr = lr
        self.reg_noise_std = reg_noise_std
        self.preview_every = preview_every
        self._lock = threading.Lock()

    # -- helpers ---------------------------------------------------------------
    def _to_tensor(self, img: np.ndarray) -> torch.Tensor:
        """HxWx3 float [0,1] -> 1x3xHxW."""
        return torch.from_numpy(img.transpose(2, 0, 1)).unsqueeze(0).float().to(self.device)

    def new_generator(self, h: int, w: int, seed: int = 0) -> GeneratorState:
        g = torch.Generator().manual_seed(seed)
        z = (torch.rand(1, 32, h, w, generator=g) * 0.1).to(self.device)
        torch.manual_seed(seed)
        net = SkipGenerator().to(self.device)
        opt = torch.optim.Adam(net.parameters(), lr=self.lr)
        return GeneratorState(net, z, opt)

    # -- [model train] -----------------------------------------------------------
    def train(self, gen: Optional[GeneratorState], target: np.ndarray, loss_weight: np.ndarray,
              iterations: int, progress: Optional[ProgressFn] = None,
              should_stop: Callable[[], bool] = lambda: False) -> GeneratorState:
        """Fit the generator to `target` where `loss_weight` > 0. Returns the next generator version.

        target: HxWx3 float in [0,1]. loss_weight: HxW float (0 = reconstruct freely, 1 = must match).
        """
        h, w = target.shape[:2]
        with self._lock:
            if gen is None:
                gen = self.new_generator(h, w)
            else:
                gen.version += 1
            t = self._to_tensor(target)
            wgt = torch.from_numpy(loss_weight[None, None].astype(np.float32)).to(self.device)
            denom = wgt.sum().clamp_min(1.0) * 3
            gen.net.train()
            for i in range(1, iterations + 1):
                if should_stop():
                    break
                z = gen.z + torch.randn_like(gen.z) * self.reg_noise_std
                gen.opt.zero_grad(set_to_none=True)
                out = gen.net(z)
                loss = (((out - t) ** 2) * wgt).sum() / denom
                loss.backward()
                gen.opt.step()
                gen.iterations += 1
                if progress is not None:
                    preview = None
                    if i % self.preview_every == 0 or i == iterations:
                        preview = self._render(gen)
                    progress(i, iterations, float(loss.item()), preview)
            return gen

    # -- [model translate] -------------------------------------------------------
    def _render(self, gen: GeneratorState) -> np.ndarray:
        # BatchNorm stays in batch-statistics mode (as during fitting), so the render matches training.
        with torch.no_grad():
            out = gen.net(gen.z)
        return out[0].permute(1, 2, 0).clamp(0, 1).cpu().numpy()

    def translate(self, gen: GeneratorState) -> np.ndarray:
        """generator -> restoration (HxWx3 float in [0,1])."""
        with self._lock:
            return self._render(gen)
