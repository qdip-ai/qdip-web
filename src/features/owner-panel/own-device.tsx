'use client'

import { useEffect } from 'react'

/** Whoever sees the panel is the owner: this browser is no longer counted on any QDIP site (public/statistics.js). */
export function OwnDevice() {
  useEffect(() => {
    if (location.hostname.endsWith('qdip.ai'))
      document.cookie = 'me=1;domain=.qdip.ai;path=/;max-age=34560000;secure;samesite=lax'
  }, [])
  return null
}
