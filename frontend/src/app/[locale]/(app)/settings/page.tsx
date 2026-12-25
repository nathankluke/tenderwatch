'use client'

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { createClient } from '@/lib/supabase/client'
import { useProfiles } from '@/context/ProfileContext'
import { api } from '@/lib/api'

export default function SettingsPage() {
  const locale = useLocale()
  const de = locale === 'de'
  const { activeProfileId } = useProfiles()
  const [email, setEmail] = useState('')
  const [lastScan, setLastScan] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState('')

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? '')
    })

    fetch(`${process.env.NEXT_PUBLIC_API_URL}/health`)
      .then(r => r.json())
      .then(d => setLastScan(d.last_scrape))
      .catch(() => {})
  }, [])

  const triggerScan = async () => {
    setScanning(true)
    setScanMsg('')
    try {
      await api.dashboard.scan(activeProfileId)
      setScanMsg(de ? 'Scan gestartet! Ergebnisse erscheinen in ca. 10 Minuten.' : 'Scan started! Results appear in about 10 minutes.')
    } catch {
      setScanMsg(de ? 'Scan konnte nicht gestartet werden.' : 'Could not start the scan.')
    } finally {
      setScanning(false)
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <h1 className="text-xl font-bold text-gray-900">
        {de ? 'Einstellungen' : 'Settings'}
      </h1>

      {/* Account */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-2">
        <h2 className="text-sm font-semibold text-gray-700">
          {de ? 'Konto' : 'Account'}
        </h2>
        <p className="text-sm text-gray-600">
          {de ? 'Angemeldet als' : 'Signed in as'}: <strong>{email}</strong>
        </p>
      </div>

      {/* Manual scan */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-gray-700">
          {de ? 'Manueller Scan' : 'Manual Scan'}
        </h2>
        <p className="text-xs text-gray-500">
          {de
            ? 'Startet sofort einen Scan für das ausgewählte Profil. Normalerweise läuft dies täglich automatisch um 05:30 Uhr.'
            : 'Immediately scans for the selected profile. This normally runs automatically every day at 05:30.'}
        </p>
        {lastScan && (
          <p className="text-xs text-gray-400">
            {de ? 'Letzter Scan' : 'Last scan'}: {new Date(lastScan).toLocaleString()}
          </p>
        )}
        <button
          onClick={triggerScan}
          disabled={scanning || !activeProfileId}
          className="px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 transition-opacity"
          style={{ background: 'var(--navy)' }}
        >
          {scanning ? (de ? 'Scan läuft...' : 'Scanning...') : `▶ ${de ? 'Scan jetzt starten' : 'Start Scan Now'}`}
        </button>
        {scanMsg && <p className="text-sm">{scanMsg}</p>}
      </div>

      {/* Platform info */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">
          {de ? 'Aktive Plattformen' : 'Active Platforms'}
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {['TED Europa'].map(p => (
            <div key={p} className="flex items-center gap-2 text-sm text-gray-600">
              <span className="w-2 h-2 rounded-full bg-green-400 flex-shrink-0" />
              {p}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
