"""Compare fine-tuning variants on the sample data (dev script, not part of the app)."""
import sys
import time

import numpy as np
import torch

from backend import analysis, data, models

root = "sample_data"
text = open(f"{root}/labels.csv").read()
import os
avail = set(os.listdir(f"{root}/images"))
ims, names, labels = data.parse_labels_csv(text, avail)
ds = data.Dataset(models.Path(f"{root}/images"), ims, names, labels)
cfg = dict(epochs=8, learning_rate=1e-3, batch_size=32, image_size=128, val_fraction=0.2, test_fraction=0.2,
           seed=0, finetune_epochs=4, attention_loss_weight=float(sys.argv[1]) if len(sys.argv) > 1 else 2.0)
split = data.decompose_split(ds, 0.2, 0.2, 0)
idx = ds.index()
lab = lambda ids: torch.from_numpy(ds.labels[[idx[i] for i in ids]])
cache = models.ImageCache(ds.root, 128)
m1 = models.train_classifier("simple_cnn", cache, split["training_images"], lab, cfg, lambda e: None)
val, test = split["validation_images"], split["test_images"]
j = names.index("effusion")
pos = [i for i in val if ds.labels[idx[i], j] == 1][:8]
guid = []
for im in pos:
    # draw over the effusion side: use whole lower lung band
    guid.append({"image": im, "label_idx": j, "mask": analysis.polygon_to_mask([[0.12, 0.5], [0.88, 0.5], [0.88, 0.9], [0.12, 0.9]], 128)})
t = time.time()
m2 = models.finetune_classifier(m1, cache, split["training_images"], lab, guid, cfg, print)
b = models.predict_probs(m1, cache, test); a = models.predict_probs(m2, cache, test)
for r in analysis.evaluate(b, a, lab(test).numpy(), names):
    print(r["label"], "auc %.3f->%.3f f1 %.3f->%.3f" % (r["before"]["auc"] or 0, r["after"]["auc"] or 0, r["before"]["f1"], r["after"]["f1"]))
print("time", time.time() - t)
