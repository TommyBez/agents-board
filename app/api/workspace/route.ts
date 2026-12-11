import { apiMember, boardJson } from '@/app/api/board-response'
import { loadWorkspace } from '@/lib/workspace-query'

export async function GET() {
  const member = await apiMember()
  return member instanceof Response ? member : boardJson(await loadWorkspace(member))
}
