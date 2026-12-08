import { handleProxyRequest } from './proxyCore';

export const onRequest: PagesFunction = async (context) => {
  return handleProxyRequest(context.request);
};
