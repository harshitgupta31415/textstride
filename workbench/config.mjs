export const config={
  "slug": "textstride",
  "fields": [
    {
      "id": "catalog",
      "label": "Catalog",
      "value": "Green Tea\nMint Tea\nCafé\nCat\nCot",
      "kind": "text",
      "rows": 6
    },
    {
      "id": "queries",
      "label": "Incoming labels",
      "value": "green  tea\nMint Te\nCafé\ncut\nTea House",
      "kind": "text",
      "rows": 6
    },
    {
      "id": "cutoff",
      "label": "Maximum edits",
      "value": 1,
      "kind": "number",
      "min": 0,
      "max": 8,
      "step": 1
    },
    {
      "id": "review",
      "label": "Include",
      "value": "all",
      "kind": "select",
      "options": [
        [
          "all",
          "All results"
        ],
        [
          "queue",
          "Needs review"
        ],
        [
          "ties",
          "Ambiguous only"
        ]
      ]
    }
  ]
}
