import { useEffect } from 'react'
import { useRoute } from './lib/router'
import { initAuth, useAuth } from './lib/auth'
import { Library } from './views/Library'
import { Editor } from './views/Editor'
import { Trash } from './views/Trash'
import { Auth } from './views/Auth'
import { SharedView } from './views/Shared'

export default function App() {
  const route = useRoute()
  const auth = useAuth()
  useEffect(() => void initAuth(), [])

  // Share links open for anyone, signed in or not.
  if (route.name === 'shared') return <SharedView key={route.token} token={route.token} />
  if (auth.status === 'loading') return <div className="splash" />
  if (auth.status === 'signedOut') return <Auth />
  if (route.name === 'notebook') return <Editor key={route.id} id={route.id} pageId={route.pageId} />
  if (route.name === 'trash') return <Trash />
  return <Library folderId={route.folderId} />
}
