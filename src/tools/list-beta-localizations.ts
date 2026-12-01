import { z } from 'zod';
import { AppleClientError, type AppleClient } from '../apple/client.js';
import { createPaginator, paginationInput, pageLinks, type PaginationOptions } from './pagination.js';
import { resourceId, ToolError } from './shared.js';

export const listBetaAppLocalizationsInput = z.strictObject({ appId: resourceId, ...paginationInput });
export const listBetaBuildLocalizationsInput = z.strictObject({ buildId: resourceId, ...paginationInput });

const locale = z.string().nullable();
const betaText = z.string().nullable().default(null);

function createBetaLocalizationPaginator<Shape extends z.ZodRawShape>(
  client: AppleClient,
  type: 'betaAppLocalizations' | 'betaBuildLocalizations',
  shape: Shape,
  options: PaginationOptions,
) {
  const responseSchema = z.object({
    data: z.array(z.object({
      id: resourceId,
      type: z.literal(type),
      attributes: z.object(shape),
    })).max(100),
    links: pageLinks,
  });
  const query = { [`fields[${type}]`]: Object.keys(shape).join(',') };
  const paginate = createPaginator(async (path, query) => {
    const response = responseSchema.safeParse(await client.get(path, query));
    if (!response.success) throw new AppleClientError('upstream');
    return {
      items: response.data.data.map(({ id, attributes }) => ({ id, ...attributes })),
      next: response.data.links.next,
    };
  }, options);
  return (parentPath: string, limit: number, cursor?: string) =>
    paginate({ path: `${parentPath}/${type}`, limit, cursor, query });
}

export function createListBetaAppLocalizations(client: AppleClient, options: PaginationOptions = {}) {
  const paginate = createBetaLocalizationPaginator(client, 'betaAppLocalizations', {
    locale,
    description: betaText,
  }, options);
  return async (input: unknown) => {
    const parsed = listBetaAppLocalizationsInput.safeParse(input);
    if (!parsed.success) throw new ToolError('invalid_input', 'Invalid list_beta_app_localizations arguments.');
    const { appId, limit, cursor } = parsed.data;
    return paginate(`/v1/apps/${encodeURIComponent(appId)}`, limit, cursor);
  };
}

export function createListBetaBuildLocalizations(client: AppleClient, options: PaginationOptions = {}) {
  const paginate = createBetaLocalizationPaginator(client, 'betaBuildLocalizations', {
    locale,
    whatsNew: betaText,
  }, options);
  return async (input: unknown) => {
    const parsed = listBetaBuildLocalizationsInput.safeParse(input);
    if (!parsed.success) throw new ToolError('invalid_input', 'Invalid list_beta_build_localizations arguments.');
    const { buildId, limit, cursor } = parsed.data;
    return paginate(`/v1/builds/${encodeURIComponent(buildId)}`, limit, cursor);
  };
}
