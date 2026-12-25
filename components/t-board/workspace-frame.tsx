export const NAVIGATION = 'sidebar'
export const SIDEBAR_STORAGE = 'sidebar'

export const SidebarStateScript = () => (
  <script>
    {`try{if(localStorage.getItem('${SIDEBAR_STORAGE}')==='collapsed'){document.documentElement.dataset.sidebar='collapsed'}}catch{}`}
  </script>
)
