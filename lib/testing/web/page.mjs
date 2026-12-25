const named = (role) => (scope, name) => scope.getByRole(role, { name, exact: true })

export const button = named('button')
export const link = named('link')
export const textbox = named('textbox')
export const status = named('status')
export const dialog = named('dialog')

export const heading = (scope, name, level = 1) => scope.getByRole('heading', { name, exact: true, level })
export const article = (scope, text) => scope.getByRole('article').filter({ hasText: text })
export const visible = (locator) => locator.filter({ visible: true })

export const until = async (locator, holds) => {
  await locator.page().waitForFunction(holds, await locator.elementHandle(), { timeout: 10_000 })
}

export const follow = async (target, url) => {
  await target.click()
  await target.page().waitForURL(url)
}

export const closeWith = async (container, name) => {
  await button(container, name).click()
  await container.waitFor({ state: 'detached' })
}

export const choose = async (trigger, name, role = 'option') => {
  await trigger.click()
  await trigger.page().getByRole(role, { name, exact: true }).click()
}
