# api 1 fixes

Deliberate changes to what an api 1 fixture or kit example draws, one line each as
`- <kind>: <what changed and why>`, with an example kind named `<folder>/<kind id>`.
`node tools/vis-looks.mjs check` accepts a changed look only for a kind listed here.

- runtime: a raw kind whose canvas snapshot fails now posts the empty still with an error, so the host reads it as failed instead of none; no member, value or look changes.
