import { useRoute } from './lib/router'
import { Library } from './views/Library'
import { Editor } from './views/Editor'
import { Trash } from './views/Trash'

export default function App() {
  const route = useRoute()
  if (route.name === 'notebook') return <Editor key={route.id} id={route.id} pageId={route.pageId} />
  if (route.name === 'trash') return <Trash />
  return <Library folderId={route.folderId} />
}
