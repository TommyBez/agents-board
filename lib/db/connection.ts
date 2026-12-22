export const verifiedTls = (url: string | undefined): string | undefined => url?.replace('sslmode=require', 'sslmode=verify-full')
