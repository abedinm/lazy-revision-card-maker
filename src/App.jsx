import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  ImageUp,
  Layers3,
  Loader2,
  RotateCcw,
  Sparkles,
  UploadCloud,
} from 'lucide-react'
import './App.css'

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.mjs',
  import.meta.url,
).toString()

const STORAGE_KEY = 'lazy-revision-card-maker-v1'
const today = () => new Date().toISOString().slice(0, 10)

const sampleText = `Cellular respiration releases energy from glucose.
Glycolysis happens in the cytoplasm and breaks glucose into pyruvate.
The Krebs cycle happens in the mitochondrial matrix and produces electron carriers.
The electron transport chain happens on the inner mitochondrial membrane.
Aerobic respiration needs oxygen and produces much more ATP than anaerobic respiration.
Photosynthesis stores energy in glucose, while respiration releases energy from glucose.
Key exam point: mitochondria are the site of aerobic respiration in eukaryotic cells.`

const stopWords = new Set([
  'about',
  'after',
  'also',
  'because',
  'before',
  'between',
  'could',
  'during',
  'from',
  'happens',
  'have',
  'into',
  'main',
  'more',
  'most',
  'needs',
  'notes',
  'only',
  'other',
  'than',
  'that',
  'their',
  'then',
  'there',
  'these',
  'this',
  'while',
  'with',
])

const formatLabels = {
  definition: 'Definition',
  mcq: 'MCQ',
  short: 'Short Answer',
  comparison: 'Comparison',
  diagram: 'Diagram Label',
}

function splitLines(text) {
  return text
    .split(/\n|(?<=[.!?])\s+/)
    .map((line) => line.replace(/^\s*[-*•]?\s*\d*\.?\s*/, '').trim())
    .filter(Boolean)
}

function titleCase(value) {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function keywordsFrom(lines) {
  const counts = new Map()
  lines
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 3 && !stopWords.has(word))
    .forEach((word) => counts.set(word, (counts.get(word) || 0) + 1))

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([word]) => titleCase(word))
}

function scheduleAfter(quality, currentBox = 0) {
  const nextBox = quality === 'easy' ? Math.min(currentBox + 2, 5) : quality === 'good' ? Math.min(currentBox + 1, 5) : 0
  const intervals = [1, 2, 4, 7, 14, 30]
  const date = new Date()
  date.setDate(date.getDate() + intervals[nextBox])
  return { box: nextBox, due: date.toISOString().slice(0, 10) }
}

function makeCards(text) {
  const lines = splitLines(text || sampleText)
  const keywords = keywordsFrom(lines)
  const cards = []
  const sourceLines = lines.length ? lines : splitLines(sampleText)

  keywords.slice(0, 5).forEach((keyword, index) => {
    const evidence = sourceLines.find((line) => line.toLowerCase().includes(keyword.toLowerCase())) || sourceLines[index % sourceLines.length]
    cards.push({
      id: crypto.randomUUID(),
      type: 'definition',
      concept: keyword,
      front: `Define ${keyword}.`,
      back: evidence,
      due: today(),
      box: 0,
      correct: 0,
      attempts: 0,
    })
  })

  keywords.slice(0, 4).forEach((keyword, index) => {
    const evidence = sourceLines.find((line) => line.toLowerCase().includes(keyword.toLowerCase())) || sourceLines[index % sourceLines.length]
    const distractors = keywords.filter((item) => item !== keyword).slice(index, index + 3)
    cards.push({
      id: crypto.randomUUID(),
      type: 'mcq',
      concept: keyword,
      front: `Which option best matches this clue: "${evidence.slice(0, 96)}"?`,
      back: keyword,
      options: [keyword, ...distractors].slice(0, 4),
      due: today(),
      box: 0,
      correct: 0,
      attempts: 0,
    })
  })

  sourceLines.slice(0, 4).forEach((line, index) => {
    cards.push({
      id: crypto.randomUUID(),
      type: 'short',
      concept: keywords[index] || 'Key Idea',
      front: `Explain this in one sentence: ${keywords[index] || 'the key idea'}.`,
      back: line,
      due: today(),
      box: 0,
      correct: 0,
      attempts: 0,
    })
  })

  for (let index = 0; index < Math.min(3, keywords.length - 1); index += 1) {
    cards.push({
      id: crypto.randomUUID(),
      type: 'comparison',
      concept: `${keywords[index]} vs ${keywords[index + 1]}`,
      front: `Compare ${keywords[index]} and ${keywords[index + 1]}.`,
      back: `${keywords[index]}: ${sourceLines[index % sourceLines.length]} | ${keywords[index + 1]}: ${sourceLines[(index + 1) % sourceLines.length]}`,
      due: today(),
      box: 0,
      correct: 0,
      attempts: 0,
    })
  }

  keywords.slice(0, 4).forEach((keyword, index) => {
    cards.push({
      id: crypto.randomUUID(),
      type: 'diagram',
      concept: keyword,
      front: `Label part ${index + 1} on a diagram: ${keyword}`,
      back: sourceLines[index % sourceLines.length],
      due: today(),
      box: 0,
      correct: 0,
      attempts: 0,
    })
  })

  return { cards, keywords, lines: sourceLines }
}

function initialStudyState() {
  const generated = makeCards(sampleText)
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (saved?.deck?.length) {
      return {
        deck: saved.deck,
        keywords: saved.keywords || generated.keywords,
        activeId: saved.deck[0].id,
      }
    }
  } catch {
    // Ignore invalid saved progress and start fresh.
  }
  return {
    deck: generated.cards,
    keywords: generated.keywords,
    activeId: generated.cards[0]?.id,
  }
}

async function extractPdfText(file) {
  const data = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const pages = []
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    pages.push(content.items.map((item) => item.str).join(' '))
  }
  return pages.join('\n')
}

async function extractFileText(file) {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return extractPdfText(file)
  }
  if (file.type.startsWith('image/')) {
    return `Screenshot uploaded: ${file.name}. Add or paste any visible lecture text from the screenshot for better cards. Key visual review: diagram labels, headings, arrows, and highlighted terms.`
  }
  return file.text()
}

function App() {
  const [rawText, setRawText] = useState(sampleText)
  const [studyState, setStudyState] = useState(initialStudyState)
  const { deck, keywords, activeId } = studyState
  const [showAnswer, setShowAnswer] = useState(false)
  const [isExtracting, setIsExtracting] = useState(false)
  const [notice, setNotice] = useState('Ready')
  const fileRef = useRef(null)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ deck, keywords }))
  }, [deck, keywords])

  const activeCard = deck.find((card) => card.id === activeId) || deck[0]
  const dueCards = deck.filter((card) => card.due <= today())
  const mastered = deck.filter((card) => card.box >= 4).length
  const accuracy = deck.reduce((sum, card) => sum + card.correct, 0) / Math.max(1, deck.reduce((sum, card) => sum + card.attempts, 0))

  const generateDeck = () => {
    const result = makeCards(rawText)
    setStudyState({ deck: result.cards, keywords: result.keywords, activeId: result.cards[0]?.id })
    setShowAnswer(false)
    setNotice(`Generated ${result.cards.length} cards`)
  }

  const handleFile = async (file) => {
    if (!file) return
    setIsExtracting(true)
    setNotice(`Extracting ${file.name}...`)
    try {
      const text = await extractFileText(file)
      setRawText((current) => `${current.trim()}\n\n${text}`.trim())
      setNotice('Content extracted. Generate cards when ready.')
    } catch (error) {
      setNotice(`Could not extract file: ${error.message}`)
    } finally {
      setIsExtracting(false)
    }
  }

  const grade = (quality) => {
    if (!activeCard) return
    const schedule = scheduleAfter(quality, activeCard.box)
    const updated = deck.map((card) => {
      if (card.id !== activeCard.id) return card
      return {
        ...card,
        ...schedule,
        attempts: card.attempts + 1,
        correct: card.correct + (quality === 'again' ? 0 : 1),
      }
    })
    const next = updated.find((card) => card.due <= today() && card.id !== activeCard.id) || updated.find((card) => card.id !== activeCard.id) || updated[0]
    setStudyState((current) => ({ ...current, deck: updated, activeId: next?.id }))
    setShowAnswer(false)
  }

  const exportCsv = () => {
    const rows = [
      ['type', 'concept', 'front', 'back', 'options', 'due', 'box', 'correct', 'attempts'],
      ...deck.map((card) => [
        card.type,
        card.concept,
        card.front,
        card.back,
        card.options?.join(' | ') || '',
        card.due,
        card.box,
        card.correct,
        card.attempts,
      ]),
    ]
    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'lazy-revision-cards.csv'
    link.click()
    URL.revokeObjectURL(url)
    setNotice('CSV exported')
  }

  return (
    <main className="app">
      <header className="topbar">
        <div className="brand">
          <span><Layers3 size={22} /></span>
          <div>
            <strong>Lazy Revision Card Maker</strong>
            <small>Lecture notes into spaced flashcards</small>
          </div>
        </div>
        <div className="status">
          {isExtracting ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />}
          {notice}
        </div>
      </header>

      <section className="hero">
        <div>
          <span className="eyebrow"><BookOpen size={16} /> Study less randomly</span>
          <h1>Drop lecture notes. Get revision cards that know when to come back.</h1>
          <p>
            Upload lecture notes, screenshots, PDFs, or paste text. Generate definition, MCQ,
            short answer, comparison, and diagram label cards with spaced repetition scheduling.
          </p>
        </div>
        <div className="hero-card">
          <span><CheckCircle2 size={18} /> Local progress tracking</span>
          <span><CalendarClock size={18} /> Spaced repetition dates</span>
          <span><Download size={18} /> CSV export</span>
        </div>
      </section>

      <section className="workspace">
        <aside className="input-stack">
          <section className="panel">
            <div className="panel-head">
              <h2><UploadCloud size={19} /> Add materials</h2>
              <button className="mini" onClick={() => fileRef.current?.click()}>
                <FileText size={15} /> Upload
              </button>
            </div>
            <button
              className="dropzone"
              onClick={() => fileRef.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                handleFile(event.dataTransfer.files[0])
              }}
            >
              <ImageUp size={32} />
              <strong>Drop PDF, screenshot, .txt, or notes file</strong>
              <small>PDF text is extracted. Screenshot uploads create a prompt to paste visible text.</small>
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".pdf,.txt,.md,.csv,image/*"
              onChange={(event) => handleFile(event.target.files[0])}
            />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2><FileText size={19} /> Notes</h2>
              <button className="mini" onClick={() => setRawText(sampleText)}>
                <RotateCcw size={15} /> Sample
              </button>
            </div>
            <textarea value={rawText} onChange={(event) => setRawText(event.target.value)} />
            <button className="generate" onClick={generateDeck}>
              <Sparkles size={18} /> Generate flashcards
            </button>
          </section>

          <section className="panel keyword-panel">
            <h2>Extracted concepts</h2>
            <div className="keyword-row">
              {keywords.map((keyword) => <span key={keyword}>{keyword}</span>)}
            </div>
          </section>
        </aside>

        <section className="study-area">
          <div className="stats-grid">
            <Stat label="Cards" value={deck.length} />
            <Stat label="Due today" value={dueCards.length} />
            <Stat label="Mastered" value={mastered} />
            <Stat label="Accuracy" value={`${Math.round(accuracy * 100)}%`} />
          </div>

          {activeCard && (
            <article className={`flashcard ${activeCard.type}`}>
              <div className="card-top">
                <span>{formatLabels[activeCard.type]}</span>
                <small>Due {activeCard.due} - Box {activeCard.box}</small>
              </div>
              <h2>{activeCard.front}</h2>
              {activeCard.options && (
                <div className="mcq-options">
                  {activeCard.options.map((option) => <button key={option}>{option}</button>)}
                </div>
              )}
              {activeCard.type === 'diagram' && (
                <div className="diagram-card">
                  <span>1</span><span>2</span><span>3</span>
                  <strong>{activeCard.concept}</strong>
                </div>
              )}
              {showAnswer && <p className="answer">{activeCard.back}</p>}
              <div className="review-actions">
                <button className="secondary" onClick={() => setShowAnswer(!showAnswer)}>
                  {showAnswer ? 'Hide answer' : 'Show answer'}
                </button>
                <button onClick={() => grade('again')}>Again</button>
                <button onClick={() => grade('good')}>Good</button>
                <button onClick={() => grade('easy')}>Easy</button>
              </div>
            </article>
          )}

          <section className="deck-panel">
            <div className="panel-head">
              <h2><BarChart3 size={19} /> Deck</h2>
              <button className="mini" onClick={exportCsv}>
                <Download size={15} /> Export CSV
              </button>
            </div>
            <div className="deck-list">
              {deck.map((card) => (
                <button
                  className={card.id === activeCard?.id ? 'active' : ''}
                  key={card.id}
                  onClick={() => {
                    setStudyState((current) => ({ ...current, activeId: card.id }))
                    setShowAnswer(false)
                  }}
                >
                  <span>{formatLabels[card.type]}</span>
                  <strong>{card.concept}</strong>
                  <small>Due {card.due}</small>
                </button>
              ))}
            </div>
          </section>
        </section>
      </section>
    </main>
  )
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

export default App
