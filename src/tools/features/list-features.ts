import { BaseTool } from '../base.js';
import { ProductboardAPIClient, extractResponseData } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ListFeaturesParams {
  status?: 'new' | 'in_progress' | 'validation' | 'done' | 'archived';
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

export class ListFeaturesTool extends BaseTool<ListFeaturesParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_feature_list',
      'List features with optional filtering and pagination',
      {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['new', 'in_progress', 'validation', 'done', 'archived'],
            description: 'Filter by feature status',
          },
          product_id: {
            type: 'string',
            description: 'Filter by product ID',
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
            maximum: 1000,
            default: 20,
            description: 'Number of results per page',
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

  protected async executeInternal(params: ListFeaturesParams): Promise<unknown> {
    // v2 /entities only supports type[] as a query filter; all other
    // filtering (search, tags, status, owner) is applied client-side.
    const queryParams: Record<string, any> = { 'type[]': 'feature' };

    const response = await this.apiClient.get('/entities', queryParams);

    let features = extractResponseData(response);

    // Client-side filtering
    if (params.search) {
      const q = params.search.toLowerCase();
      features = features.filter((f: any) => {
        const fields = f.fields || f;
        const name = (fields.name || '').toLowerCase();
        const desc = (fields.description || '').toLowerCase();
        return name.includes(q) || desc.includes(q);
      });
    }
    if (params.status) {
      features = features.filter((f: any) => {
        const fields = f.fields || f;
        const statusName = fields.status?.name?.toLowerCase();
        return statusName === params.status!.toLowerCase();
      });
    }
    if (params.owner_email) {
      features = features.filter((f: any) => {
        const fields = f.fields || f;
        return fields.owner?.email === params.owner_email;
      });
    }
    if (params.tags && params.tags.length > 0) {
      const wantedTags = params.tags.map(t => t.toLowerCase());
      features = features.filter((f: any) => {
        const fields = f.fields || f;
        const entityTags: string[] = (fields.tags || []).map((t: any) =>
          (typeof t === 'string' ? t : t.name || '').toLowerCase()
        );
        return wantedTags.every(wt => entityTags.includes(wt));
      });
    }
    if (params.product_id) {
      features = features.filter((f: any) => {
        const fields = f.fields || f;
        return fields.product?.id === params.product_id;
      });
    }

    // Apply client-side pagination
    const requestedLimit = params.limit || 20;
    const requestedOffset = params.offset || 0;
    const paginatedFeatures = features.slice(requestedOffset, requestedOffset + requestedLimit);
    
    // Helper function to strip HTML tags
    const stripHtml = (html: string): string => {
      return html
        .replace(/<[^>]*>/g, '') // Remove HTML tags
        .replace(/&nbsp;/g, ' ') // Replace non-breaking spaces
        .replace(/&lt;/g, '<')   // Replace HTML entities
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')    // Normalize whitespace
        .trim();
    };
    
    // Format response for MCP protocol
    const formattedFeatures = paginatedFeatures.map((feature: any) => {
      const f = feature.fields || feature;
      return {
        id: feature.id,
        name: f.name || 'Untitled Feature',
        description: f.description ? stripHtml(f.description) : '',
        status: f.status?.name || 'Unknown',
        owner: f.owner?.email || 'Unassigned',
        createdAt: f.createdAt || feature.createdAt,
        updatedAt: f.updatedAt || feature.updatedAt,
      };
    });
    
    // Create a text summary of the features
    const summary = formattedFeatures.length > 0
      ? `Found ${features.length} features total, showing ${formattedFeatures.length} features:\n\n` +
        formattedFeatures.map((f, i) => 
          `${i + 1}. ${f.name}\n` +
          `   Status: ${f.status}\n` +
          `   Owner: ${f.owner}\n` +
          `   Description: ${f.description ? f.description.substring(0, 200) + (f.description.length > 200 ? '...' : '') : 'No description'}\n`
        ).join('\n')
      : 'No features found.';
    
    // Return in MCP expected format
    return {
      content: [
        {
          type: 'text',
          text: summary
        }
      ]
    };
  }
}