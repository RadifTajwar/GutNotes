import { useEffect } from 'react'
import { useRoute } from './lib/router'
import { initAuth, useAuth } from './lib/auth'
import { Library } from './views/Library'
import { Editor } from './views/Editor'
import { Auth } from './views/Auth'

export default function App() {
  const route = useRoute()
  const auth = useAuth()
  useEffect(() => void initAuth(), [])

  if (auth.status === 'loading') return <div className="splash" />
  if (auth.status === 'signedOut') return <Auth />
  if (route.name === 'notebook') return <Editor key={route.id} id={route.id} />
  return <Library folderId={route.folderId} />
}
