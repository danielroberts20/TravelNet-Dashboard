// A 401 sends the browser to /login. On the login page itself that would reload the page, so an authenticated
// request made there (the trip-time fetch, say) would loop forever. Callers use these two checks to avoid it.
export const onLoginPage = (pathname) => pathname === '/login' || pathname === '/login/'

export const shouldRedirectToLogin = (pathname) => !onLoginPage(pathname)
