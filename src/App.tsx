import { useRoute } from './lib/router'
import { useT } from './lib/i18n'
import { initAuth, useAuth } from './lib/auth'
import { Library } from './views/Library'
import { Editor } from './views/Editor'
import { DocEditor } from './views/DocEditor'
import { JoinTeam } from './views/Teams'
import { useEffect, useState } from 'react'
import * as store from './lib/db'
import { Trash } from './views/Trash'
import { Auth } from './views/Auth'
import { SharedView } from './views/Shared'

export default function App() {
  const route = useRoute()
  const auth = useAuth()
  useT()
  useEffect(() => void initAuth(), [])

  // Share links open for anyone, signed in or not.
  if (route.name === 'shared') return <SharedView key={route.token} token={route.token} />
  if (auth.status === 'loading') return <div className="splash" />
  if (auth.status === 'signedOut') return <Auth />
  if (route.name === 'notebook') return <NotebookRoute key={route.id} id={route.id} pageId={route.pageId} />
  if (route.name === 'trash') return <Trash />
  if (route.name === 'join') return <JoinTeam token={route.token} />
  return <Library folderId={route.folderId} />
}

/** Opens a notebook or whiteboard in the ink editor, and a text document in the document editor. */
function NotebookRoute(props: { id: string; pageId?: string }) {
  const [kind, setKind] = useState<string | null>(null)
  useEffect(() => {
    void store.getNotebook(props.id).then((n) => setKind(n?.kind ?? 'notebook'))
  }, [props.id])
  if (!kind) return <div className="splash" />
  if (kind === 'document') return <DocEditor id={props.id} />
  return <Editor id={props.id} pageId={props.pageId} />
}
