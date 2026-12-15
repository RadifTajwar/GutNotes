import { useEffect, useState } from 'react'

export type Route =
  | { name: 'library'; folderId: string | null }
  | { name: 'notebook'; id: string; pageId?: string }
  | { name: 'trash' }
  | { name: 'shared'; token: string }
  | { name: 'join'; token: string }

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (parts[0] === 'n' && parts[1]) return { name: 'notebook', id: parts[1], pageId: parts[2] }
  if (parts[0] === 's' && parts[1]) return { name: 'shared', token: parts[1] }
  if (parts[0] === 'join' && parts[1]) return { name: 'join', token: parts[1] }
  if (parts[0] === 'trash') return { name: 'trash' }
  if (parts[0] === 'f' && parts[1]) return { name: 'library', folderId: parts[1] }
  return { name: 'library', folderId: null }
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(location.hash))
  useEffect(() => {
    const on = () => setRoute(parse(location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const go = {
  library: (folderId: string | null = null) => (location.hash = folderId ? `#/f/${folderId}` : '#/'),
  notebook: (id: string, pageId?: string) => (location.hash = pageId ? `#/n/${id}/${pageId}` : `#/n/${id}`),
  trash: () => (location.hash = '#/trash'),
  shared: (token: string) => (location.hash = `#/s/${token}`),
}
