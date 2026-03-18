import { BaseTool } from '../base.js';
import { ProductboardAPIClient, buildEntityParams } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ListFeaturesParams {
  status?: string;
  product_id?: string;
  component_id?: string;
  owner_email?: string;
  tags?: string[];
  search?: string;
  limit?: number;
  offset?: number;
  sort?: 'created_at' | 'updated_at' | 'name' | 'priority';
  order?: 'asc' | 'desc';
}

// Request timeframe explicitly — it is not in the v2 default field set
const FEATURE_FIELDS = ['name', 'description', 'status', 'owner', 'timeframe', 'teams', 'archived'];

export class ListFeaturesTool extends BaseTool<ListFeaturesParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_feature_list',
      'List features with filtering and pagination. Returns IDs, status, owner, product, timeframe.',
      {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            description: 'Filter by status name (case-insensitive substring match, e.g. "Backlog", "Completed", "Discovery")',
          },
          product_id: {
            type: 'string',
            description: 'Filter by parent product ID (from relationships)',
          },
          component_id: {
            type: 'string',
            description: 'Filter by component ID',
          },
          owner_email: {
            type: 'string',
            description: 'Filter by owner email',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Filter by tags (features must have all specified tags)',
          },
          search: {
            type: 'string',
            description: 'Search in feature names and descriptions',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 5000,
            default: 20,
            description: 'Number of results to return',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            default: 0,
            description: 'Number of results to skip',
          },
          sort: {
            type: 'string',
            enum: ['created_at', 'updated_at', 'name', 'priority'],
            default: 'created_at',
            description: 'Sort field',
          },
          order: {
            type: 'string',
            enum: ['asc', 'desc'],
            default: 'desc',
            description: 'Sort order',
          },
        },
      },
      {
        requiredPermissions: [Permission.FEATURES_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to features',
      },
      apiClient,
      logger
    );
  }

  // Extract parent product ID from relationships.data[]
  private getParentId(entity: any): string | null {
    const rels = entity.relationships?.data;
    if (Array.isArray(rels)) {
      const parent = rels.find((r: any) => r.type === 'parent');
      if (parent) return parent.target?.id || null;
    }
    return null;
  }

  protected async executeInternal(params: ListFeaturesParams): Promise<unknown> {
    this.logger.info('Listing features');

    const queryParams = buildEntityParams('feature', FEATURE_FIELDS);
    let features = await this.apiClient.getAllV2Entities<any>('/entities', queryParams);

    // Helper to strip HTML tags
    const stripHtml = (html: string): string =>
      html
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();

    // Client-side filtering
    if (params.search) {
      const q = params.search.toLowerCase();
      features = features.filter((e: any) => {
        const f = e.fields || e;
        return (f.name || '').toLowerCase().includes(q) ||
               (f.description || '').toLowerCase().includes(q);
      });
    }
    if (params.status) {
      const statusFilter = params.status.toLowerCase();
      features = features.filter((e: any) => {
        const f = e.fields || e;
        const name = (f.status?.name || '').toLowerCase();
        return name === statusFilter || name.includes(statusFilter);
      });
    }
    if (params.owner_email) {
      features = features.filter((e: any) => {
        const f = e.fields || e;
        return f.owner?.email === params.owner_email;
      });
    }
    if (params.tags && params.tags.length > 0) {
      const wantedTags = params.tags.map(t => t.toLowerCase());
      features = features.filter((e: any) => {
        const f = e.fields || e;
        const entityTags: string[] = (f.tags || []).map((t: any) =>
          (typeof t === 'string' ? t : t.name || '').toLowerCase()
        );
        return wantedTags.every(wt => entityTags.includes(wt));
      });
    }
    if (params.product_id) {
      features = features.filter((e: any) =>
        this.getParentId(e) === params.product_id
      );
    }
    if (params.component_id) {
      features = features.filter((e: any) =>
        this.getParentId(e) === params.component_id
      );
    }

    const totalFiltered = features.length;

    // Apply client-side pagination
    const limit = params.limit || 20;
    const offset = params.offset || 0;
    const page = features.slice(offset, offset + limit);

    // Format output
    const formatted = page.map((entity: any, i: number) => {
      const f = entity.fields || entity;
      const parentId = this.getParentId(entity);
      const teamName = f.teams?.[0]?.name || null;
      const tf = f.timeframe;
      const hasTimeframe = tf && tf.startDate;

      return `${offset + i + 1}. ${f.name || 'Untitled Feature'} (ID: ${entity.id})\n` +
        `   Status: ${f.status?.name || 'Unknown'}\n` +
        `   Owner: ${f.owner?.email || 'Unassigned'}\n` +
        (parentId ? `   Product: ${teamName || 'unknown'} (ID: ${parentId})\n` : '') +
        (hasTimeframe ? `   Timeframe: ${tf.startDate} to ${tf.endDate}\n` : '') +
        `   Description: ${f.description ? stripHtml(f.description).substring(0, 200) + (stripHtml(f.description).length > 200 ? '...' : '') : 'No description'}\n`;
    });

    const summary = formatted.length > 0
      ? `Found ${totalFiltered} features, showing ${formatted.length} (offset ${offset}):\n\n` + formatted.join('\n')
      : 'No features found.';

    return { content: [{ type: 'text', text: summary }] };
  }
}
