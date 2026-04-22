import { BaseTool } from '../base.js';
import { ProductboardAPIClient, buildEntityParams } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ListReleasesParams {
  release_group_id?: string;
  status?: string;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

export class ListReleasesTool extends BaseTool<ListReleasesParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_release_list',
      'List releases with optional filtering',
      {
        type: 'object',
        properties: {
          release_group_id: {
            type: 'string',
            description: 'Filter by release group',
          },
          status: {
            type: 'string',
            description: 'Filter by release status (workspace-specific values, e.g. "Planned", "Released")',
          },
          date_from: {
            type: 'string',
            format: 'date',
            description: 'Filter releases after this date',
          },
          date_to: {
            type: 'string',
            format: 'date',
            description: 'Filter releases before this date',
          },
          limit: {
            type: 'number',
            minimum: 1,
            maximum: 100,
            default: 20,
            description: 'Maximum number of releases to return',
          },
          offset: {
            type: 'number',
            minimum: 0,
            default: 0,
            description: 'Number of releases to skip',
          },
        },
      },
      {
        requiredPermissions: [Permission.RELEASES_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to releases',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: ListReleasesParams = {}): Promise<unknown> {
    this.logger.info('Listing releases');

    let allReleases = await this.apiClient.getAllV2Entities<any>('/entities', buildEntityParams('release'));

    // Client-side filtering
    if (params.release_group_id) {
      allReleases = allReleases.filter((r: any) => {
        const rels: any[] = r.relationships?.data ?? [];
        return rels.some((rel: any) =>
          (rel.type === 'parent' || rel.type === 'release_group') && rel.target?.id === params.release_group_id
        );
      });
    }
    if (params.status) {
      allReleases = allReleases.filter((r: any) => {
        const f = r.fields || r;
        const statusName = f.state?.name || f.status?.name || f.status;
        return typeof statusName === 'string' && statusName.toLowerCase() === params.status!.toLowerCase();
      });
    }
    if (params.date_from) {
      allReleases = allReleases.filter((r: any) => {
        const f = r.fields || r;
        const date = f.release_date || f.date;
        return date && date >= params.date_from!;
      });
    }
    if (params.date_to) {
      allReleases = allReleases.filter((r: any) => {
        const f = r.fields || r;
        const date = f.release_date || f.date;
        return date && date <= params.date_to!;
      });
    }
    const limit = params.limit || 20;
    const offset = params.offset || 0;
    const releases = allReleases.slice(offset, offset + limit);

    const stripHtml = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

    const formatted = releases.map((r: any, i: number) => {
      const f = r.fields || r;
      return `${offset + i + 1}. ${f.name || 'Untitled Release'} (ID: ${r.id})\n` +
        `   Status: ${f.state?.name || f.status?.name || f.status || 'Unknown'}\n` +
        (f.release_date ? `   Date: ${f.release_date}\n` : '') +
        (f.description ? `   Description: ${stripHtml(f.description).substring(0, 150)}\n` : '');
    });

    const summary = releases.length > 0
      ? `Found ${allReleases.length} releases, showing ${releases.length}:\n\n` + formatted.join('\n')
      : 'No releases found.';

    return { content: [{ type: 'text', text: summary }] };
  }
}