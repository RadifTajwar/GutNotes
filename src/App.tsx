import { useRoute } from './lib/router'
import { Library } from './views/Library'
import { Editor } from './views/Editor'

export default function App() {
  const route = useRoute()
  if (route.name === 'notebook') return <Editor key={route.id} id={route.id} />
  return <Library folderId={route.folderId} />
}
