import { useState, useRef, useEffect, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'

// ---------------------------------------------------------------------------
// Toast notification system
// ---------------------------------------------------------------------------
function Toast({ toasts, removeToast }) {
  return (
    <div className="toast-container" aria-live="polite" aria-atomic="false">
      {toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.type}`} role="alert">
          <span>{t.message}</span>
          <button className="toast-close" onClick={() => removeToast(t.id)} aria-label="Dismiss">×</button>
        </div>
      ))}
    </div>
  )
}

function useToasts() {
  const [toasts, setToasts] = useState([])

  const addToast = useCallback((message, type = 'info', duration = 4000) => {
    const id = Date.now() + Math.random()
    setToasts(prev => [...prev, { id, message, type }])
    if (duration > 0) {
      setTimeout(() => removeToast(id), duration)
    }
    return id
  }, [])

  const removeToast = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  return { toasts, addToast, removeToast }
}

// ---------------------------------------------------------------------------
// Confirm Modal (kept only for destructive actions like delete)
// ---------------------------------------------------------------------------
function ConfirmModal({ config, onClose }) {
  if (!config.isOpen) return null
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div className="glass-panel modal-content">
        <h3 className="modal-title" id="modal-title">{config.title}</h3>
        <p className="modal-message">{config.message}</p>
        <div className="modal-buttons">
          <button
            className="neon-button"
            style={{ borderColor: 'var(--text-muted)', color: 'var(--text-muted)' }}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="neon-button"
            onClick={() => { config.onConfirm?.(); onClose() }}
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main App
// ---------------------------------------------------------------------------
function App() {
  // --- Theme ---
  const [theme, setTheme] = useState(() => localStorage.getItem('kvTheme') || 'dark')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('kvTheme', theme)
  }, [theme])

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark')

  // --- Toasts ---
  const { toasts, addToast, removeToast } = useToasts()

  // --- Ingest / Scan ---
  const [ingesting, setIngesting] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [uploadedPdfName, setUploadedPdfName] = useState(null)
  const fileInputRef = useRef(null)       // image upload
  const pdfInputRef = useRef(null)        // pdf upload

  // --- Chat Management ---
  const [editingChatId, setEditingChatId] = useState(null)
  const [editTitle, setEditTitle] = useState('')
  const [openMenuId, setOpenMenuId] = useState(null)

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = () => setOpenMenuId(null)
    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [])

  // --- Confirm Modal (delete only) ---
  const [modalConfig, setModalConfig] = useState({ isOpen: false, title: '', message: '', onConfirm: null })
  const showConfirm = (title, message, onConfirm) => setModalConfig({ isOpen: true, title, message, onConfirm })
  const closeModal = () => setModalConfig(prev => ({ ...prev, isOpen: false }))

  // --- Multi-Session Chat ---
  const [sessions, setSessions] = useState(() => {
    try {
      const saved = localStorage.getItem('knowledgeVaultSessions')
      if (saved) return JSON.parse(saved)
    } catch {
      // corrupted storage — start fresh
    }
    return [{
      id: Date.now(),
      title: 'New Chat',
      pinned: false,
      messages: [],
    }]
  })
  const [activeSessionId, setActiveSessionId] = useState(() => sessions[0]?.id ?? Date.now())
  const [chatInput, setChatInput] = useState('')
  const [isAsking, setIsAsking] = useState(false)
  const chatEndRef = useRef(null)

  // Save sessions to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem('knowledgeVaultSessions', JSON.stringify(sessions))
  }, [sessions])

  const activeSession = sessions.find(s => s.id === activeSessionId) ?? sessions[0]

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [activeSession?.messages])

  // --- Keyboard shortcuts ---
  useEffect(() => {
    const handler = (e) => {
      // Ctrl/Cmd + N → new chat
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault()
        createNewChat()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [sessions])

  // --- Session operations ---
  const createNewChat = () => {
    const newSession = {
      id: Date.now(),
      title: `Chat ${sessions.length + 1}`,
      pinned: false,
      messages: [],
    }
    setSessions(prev => [newSession, ...prev])
    setActiveSessionId(newSession.id)
  }

  const togglePin = (e, id) => {
    e.stopPropagation()
    setSessions(prev => prev.map(s => s.id === id ? { ...s, pinned: !s.pinned } : s))
  }

  const deleteChat = (e, id) => {
    e.stopPropagation()
    showConfirm('Delete Chat', 'Are you sure you want to delete this chat?', () => {
      setSessions(prev => {
        const updated = prev.filter(s => s.id !== id)
        const fallback = [{ id: Date.now(), title: 'New Chat', pinned: false, messages: [] }]
        const next = updated.length === 0 ? fallback : updated
        if (activeSessionId === id) setActiveSessionId(next[0].id)
        return next
      })
    })
  }

  const startRename = (e, id, currentTitle) => {
    e.stopPropagation()
    setEditingChatId(id)
    setEditTitle(currentTitle)
  }

  const saveRename = (e, id) => {
    e.stopPropagation()
    if (editTitle.trim()) {
      setSessions(prev => prev.map(s => s.id === id ? { ...s, title: editTitle.trim() } : s))
    }
    setEditingChatId(null)
  }

  const handleRenameKeyDown = (e, id) => {
    if (e.key === 'Enter') saveRename(e, id)
    if (e.key === 'Escape') setEditingChatId(null)
  }

  const shareChat = async (e, id) => {
    e.stopPropagation()
    const session = sessions.find(s => s.id === id)
    if (!session) return
    let chatText = `# ${session.title}\n\n`
    session.messages.forEach(msg => {
      chatText += `**${msg.role === 'ai' ? 'Knowledge Vault' : 'You'}**:\n${msg.text}\n\n`
    })
    try {
      await navigator.clipboard.writeText(chatText)
      addToast('Chat copied to clipboard!', 'success')
    } catch {
      addToast('Failed to copy — check browser clipboard permissions.', 'error')
    }
  }

  // --- PDF ingest ---
  const handlePdfSelect = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    setIngesting(true)
    setUploadedPdfName(file.name)
    const formData = new FormData()
    formData.append('file', file)

    try {
      const response = await fetch('http://127.0.0.1:8000/api/ingest', {
        method: 'POST',
        body: formData,
      })
      const data = await response.json()
      if (response.ok) {
        addToast(data.message, 'success')
      } else {
        addToast(data.detail ?? 'Ingestion failed.', 'error')
      }
    } catch {
      addToast('Cannot connect to backend. Make sure FastAPI is running!', 'error')
    }
    setIngesting(false)
    if (pdfInputRef.current) pdfInputRef.current.value = ''
  }

  // Legacy: ingest the default sample_syllabus.pdf (no file upload)
  const handleIngestDefault = async () => {
    setIngesting(true)
    try {
      const response = await fetch('http://127.0.0.1:8000/api/ingest', { method: 'POST' })
      const data = await response.json()
      if (response.ok) {
        addToast(data.message, 'success')
      } else {
        addToast(data.detail ?? 'Ingestion failed.', 'error')
      }
    } catch {
      addToast('Cannot connect to backend. Make sure FastAPI is running!', 'error')
    }
    setIngesting(false)
  }

  // --- Image OCR scan ---
  const handleScanPage = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setScanning(true)
    const formData = new FormData()
    formData.append('file', file)
    try {
      const response = await fetch('http://127.0.0.1:8000/api/scan-page', {
        method: 'POST',
        body: formData,
      })
      const data = await response.json()
      if (response.ok) {
        addToast(data.message, 'success')
      } else {
        addToast(data.detail ?? 'Scan failed.', 'error')
      }
    } catch {
      addToast('Cannot connect to backend for OCR scan.', 'error')
    }
    setScanning(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  // --- Ask question ---
  const handleAsk = async (e) => {
    e.preventDefault()
    if (!chatInput.trim()) return

    const userQuestion = chatInput.trim()
    setChatInput('')
    setIsAsking(true)

    // FIX: auto-title triggers on length === 0 (empty chat), not 1
    setSessions(prev => prev.map(s => {
      if (s.id !== activeSessionId) return s
      const autoTitle = s.messages.length === 0
        ? userQuestion.substring(0, 28) + (userQuestion.length > 28 ? '…' : '')
        : s.title
      return { ...s, title: autoTitle, messages: [...s.messages, { role: 'user', text: userQuestion }] }
    }))

    try {
      const response = await fetch('http://127.0.0.1:8000/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: userQuestion }),
      })
      const data = await response.json()
      setSessions(prev => prev.map(s => {
        if (s.id !== activeSessionId) return s
        return {
          ...s,
          messages: [...s.messages, {
            role: 'ai',
            text: response.ok ? data.answer : `Error: ${data.detail}`,
          }],
        }
      }))
    } catch {
      setSessions(prev => prev.map(s => {
        if (s.id !== activeSessionId) return s
        return { ...s, messages: [...s.messages, { role: 'ai', text: 'Network error connecting to AI backend.' }] }
      }))
    }
    setIsAsking(false)
  }

  // Ctrl+Enter to send
  const handleInputKeyDown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      handleAsk(e)
    }
  }

  const sortedSessions = [...sessions].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
  const charCount = chatInput.length
  const charLimit = 500

  return (
    <>
      {/* ------------------------------------------------------------------ */}
      {/* Left Panel: Sidebar                                                  */}
      {/* ------------------------------------------------------------------ */}
      <div className="glass-panel sidebar-panel">
        <div className="vault-header">
          <div className="vault-icon">🏛️</div>
          <h1 className="vault-title">Knowledge Vault</h1>

          {/* Theme toggle */}
          <button
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>

          {/* Upload PDF for ingestion */}
          <input
            type="file"
            accept="application/pdf"
            style={{ display: 'none' }}
            ref={pdfInputRef}
            onChange={handlePdfSelect}
          />
          <button
            className="neon-button"
            onClick={() => pdfInputRef.current?.click()}
            disabled={ingesting || scanning}
            style={{ marginBottom: '10px' }}
            title="Upload a PDF to add it to your Knowledge Vault"
          >
            {ingesting ? 'Syncing…' : '📄 Upload & Sync PDF'}
          </button>

          {/* Fallback: ingest the default sample_syllabus.pdf */}
          <button
            className="neon-button"
            onClick={handleIngestDefault}
            disabled={ingesting || scanning}
            style={{ marginBottom: '10px', background: 'rgba(255,255,255,0.03)' }}
            title="Re-sync the default sample_syllabus.pdf"
          >
            {ingesting ? 'Syncing…' : '🔄 Sync Default Syllabus'}
          </button>

          {/* Scan physical page */}
          <input
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            ref={fileInputRef}
            onChange={handleScanPage}
          />
          <button
            className="neon-button"
            onClick={() => fileInputRef.current?.click()}
            disabled={ingesting || scanning}
            style={{ background: 'rgba(255,255,255,0.05)' }}
            title="Upload a photo of a textbook page to digitize it via OCR"
          >
            {scanning ? 'Scanning…' : '📷 Upload Page Image'}
          </button>
        </div>

        <button className="new-chat-btn" onClick={createNewChat} title="New chat (Ctrl+N)">
          + New Chat <kbd>Ctrl+N</kbd>
        </button>

        <div className="history-list" role="list">
          {sortedSessions.map(session => (
            <div
              key={session.id}
              className={`history-item${session.id === activeSessionId ? ' active' : ''}${session.pinned ? ' pinned' : ''}`}
              onClick={() => setActiveSessionId(session.id)}
              role="listitem"
              aria-current={session.id === activeSessionId ? 'page' : undefined}
            >
              <div className="history-item-content">
                {editingChatId === session.id ? (
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onKeyDown={(e) => handleRenameKeyDown(e, session.id)}
                    onBlur={(e) => saveRename(e, session.id)}
                    autoFocus
                    className="rename-input"
                    onClick={(e) => e.stopPropagation()}
                    aria-label="Rename chat"
                  />
                ) : (
                  <span className="chat-title">{session.title}</span>
                )}
              </div>

              <div className="chat-actions">
                <button
                  className="menu-trigger"
                  onClick={(e) => { e.stopPropagation(); setOpenMenuId(openMenuId === session.id ? null : session.id) }}
                  aria-haspopup="menu"
                  aria-expanded={openMenuId === session.id}
                  aria-label="Chat options"
                >
                  ⋮
                </button>
                {openMenuId === session.id && (
                  <div className="dropdown-menu" role="menu">
                    <button role="menuitem" onClick={(e) => { setOpenMenuId(null); shareChat(e, session.id) }}>Share</button>
                    <button role="menuitem" onClick={(e) => { setOpenMenuId(null); togglePin(e, session.id) }}>
                      {session.pinned ? 'Unpin' : 'Pin'}
                    </button>
                    <button role="menuitem" onClick={(e) => { setOpenMenuId(null); startRename(e, session.id, session.title) }}>Rename</button>
                    <button role="menuitem" className="delete-btn" onClick={(e) => { setOpenMenuId(null); deleteChat(e, session.id) }}>Delete</button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Right Panel: Chat                                                    */}
      {/* ------------------------------------------------------------------ */}
      <div className="glass-panel chat-panel">
        <div className="chat-history-view" role="log" aria-label="Chat messages">
          {(!activeSession?.messages || activeSession.messages.length === 0) ? (
            <div className="empty-state">
              <div className="empty-state-icon">🏛️</div>
              <h2>Welcome to Knowledge Vault</h2>
              <p>Upload a PDF or sync your syllabus, then ask anything about it.</p>
              <p className="empty-state-hint">💡 Press <kbd>Ctrl+N</kbd> for a new chat · <kbd>Ctrl+Enter</kbd> to send</p>
            </div>
          ) : (
            activeSession.messages.map((msg, idx) => (
              <div key={idx} className={`message ${msg.role === 'ai' ? 'msg-ai' : 'msg-user'}`}>
                {msg.role === 'ai' ? (
                  <ReactMarkdown>{msg.text}</ReactMarkdown>
                ) : (
                  msg.text
                )}
              </div>
            ))
          )}

          {isAsking && (
            <div className="message msg-ai" aria-label="Thinking…">
              <div className="loader" style={{ width: '16px', height: '16px', borderWidth: '2px' }} />
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <form className="chat-input-container" onSubmit={handleAsk}>
          <div className="input-wrapper">
            <input
              type="text"
              className="chat-input"
              placeholder="Ask a question… (Ctrl+Enter to send)"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value.slice(0, charLimit))}
              onKeyDown={handleInputKeyDown}
              disabled={isAsking}
              aria-label="Chat input"
              maxLength={charLimit}
            />
            <span className={`char-count ${charCount >= charLimit * 0.9 ? 'char-count-warn' : ''}`}>
              {charCount}/{charLimit}
            </span>
          </div>
          <button
            type="submit"
            className="send-button"
            disabled={isAsking || !chatInput.trim()}
            aria-label="Send message"
          >
            SEND
          </button>
        </form>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Overlays                                                             */}
      {/* ------------------------------------------------------------------ */}
      <ConfirmModal config={modalConfig} onClose={closeModal} />
      <Toast toasts={toasts} removeToast={removeToast} />
    </>
  )
}

export default App
