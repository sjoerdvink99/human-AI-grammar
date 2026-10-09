# A Grammar for Human-AI Systems

[Sjoerd Vink](https://sjoerdvink99.github.io/), [Alexandra Scott](https://scholar.google.com/citations?user=v0v7q6QAAAAJ&hl=en), [Manling Yang](https://scholar.google.com/citations?user=1wQouukAAAAJ&hl=en&oi=ao), [Byungmoo Kim](https://scholar.google.com/citations?user=b8hP6GUAAAAJ&hl=en), [Michael Behrisch](https://scholar.google.com/citations?user=12Bl2VgAAAAJ&hl=en), [Remco Chang](https://www.cs.tufts.edu/~remco/)

[Website](https://sjoerdvink99.github.io/human-AI-grammar/) · [Corpus](corpus/systems.json)

## Abstract

Advances in AI have expanded the capabilities of interactive systems and the complexity of the processes through which humans and AI interact. How these processes are organized shapes what users can influence, when they can intervene, and how their actions affect subsequent computation. Yet these structures remain difficult to describe and compare systematically, limiting designers’ ability to reason about alternative interaction designs. We introduce a grammar for expressing human-AI processes as transformations between representations. We apply the grammar to a corpus of 137 systems to describe and compare their processes and explore alternative interaction designs. Finally, we examine system reconstruction from grammar expressions and investigate how experts specify systems using natural-language prompts or a visual notation of the grammar.

## Grammar

```
process   :- state transform state {transform state}
state     :- rep {+ rep}
rep       :- id : role medium
id        :- identifier
role      :- instruction | artifact | selection | label | evaluation | …
medium    :- language | visual | spatial | record | tabular | graph | numeric | categorical | formal | audio | multimodal | …
transform :- actor op
actor     :- human | model | tool
op        :- generate | modify | select | specify | translate | expand | extract | decompose
           | compose | match | evaluate | execute | delegate | assign | train | …
```

Curly braces denote zero or more repetitions, and `+` joins representations within a state. In an expression, representations stand in parentheses, transformations in square brackets, and `->` connects states and transformations.

```
(prompt_1: instruction language)
-> [model generate]
-> (drafts_1: artifact language)
-> [human modify]
-> (prompt_1: instruction language)
```

`| …` marks an open vocabulary: the listed terms are seeds, and any new term is accepted. A representation may hold a single item or a collection of items with the same role and medium. Once introduced with its role and medium, it can be referred to by its identifier alone, as in `(prompt_1)`. Letters distinguish actor instances, as in `model_A` and `model_B`. A step that ends in an earlier state, with exactly the same identifiers, goes back to it, which makes a loop: in the example the user rewrites the prompt and the model drafts again.

## Getting started

```bash
npm install
npm run corpus:import
npm run dev
```

The site runs at http://localhost:3000.

## Claude Code plugin

```
/plugin marketplace add sjoerdvink99/human-AI-grammar
/plugin install human-ai@human-ai-grammar
```

| Skill | Use |
| --- | --- |
| `/human-ai:extract <paper>` | Extract grammar expressions from a paper |
| `/human-ai:design <goal>` | Design a system in conversation |
| `/human-ai:implement <design>` | Implement a design in the current codebase |

## Citation

```bibtex
@misc{vink2026grammar,
  title  = {A Grammar for Human-AI Systems},
  author = {Vink, Sjoerd and Scott, Alexandra and Yang, Manling and
            Kim, Byungmoo and Behrisch, Michael and Chang, Remco},
  year   = {2026}
}
```
