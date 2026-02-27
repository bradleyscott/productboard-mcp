import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/index.js';
import { extractResponseData } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ListNotesParams {
  feature_id?: string;
  owner_email?: string;
  company_id?: string;
  search?: string;
  tags?: string[];
  date_from?: string;
  date_to?: string;
  limit?: number;
}

export class ListNotesTool extends BaseTool<ListNotesParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_note_list',
      'List customer feedback notes',
      {
        type: 'object',
        properties: {
          feature_id: {
            type: 'string',
            description: 'Filter notes linked to a specific feature (UUID)',
          },
          owner_email: {
            type: 'string',
            description: 'Filter by note owner email',
          },
          company_id: {
            type: 'string',
            description: 'Filter by company ID (UUID)',
          },
          search: {
            type: 'string',
            description: 'Full-text search across notes',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Filter by tags (notes must have ALL specified tags)',
          },
          date_from: {
            type: 'string',
            format: 'date',
            description: 'Filter notes created after this date',
          },
          date_to: {
            type: 'string',
            format: 'date',
            description: 'Filter notes created before this date',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            default: 20,
          },
        },
      },
      {
        requiredPermissions: [Permission.NOTES_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to notes',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: ListNotesParams = {}): Promise<unknown> {
    this.logger.info('Listing notes');

    // Use correct Productboard /notes API parameter names
    const queryParams: Record<string, any> = {};

    if (params.feature_id) queryParams.featureId = params.feature_id;
    if (params.owner_email) queryParams.ownerEmail = params.owner_email;
    if (params.company_id) queryParams.companyId = params.company_id;
    if (params.search) queryParams.term = params.search;
    if (params.tags && params.tags.length > 0) queryParams.allTags = params.tags.join(',');
    if (params.date_from) queryParams.createdFrom = params.date_from;
    if (params.date_to) queryParams.createdTo = params.date_to;
    if (params.limit) queryParams.pageLimit = params.limit;

    // The /notes endpoint is v1 — different base URL and requires X-Version header
    const response = await this.apiClient.get('/notes', queryParams, {
      baseURL: 'https://api.productboard.com',
      headers: { 'X-Version': '1' },
    });

    const allNotes = extractResponseData(response);
    const limit = params.limit || 20;
    const notes = allNotes.slice(0, limit);

    const stripHtml = (s: string) => s
      .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

    // Format response — handle both top-level fields (v1 /notes) and nested fields (v2)
    const formattedNotes = notes.map((note: any) => {
      const f = note.fields || note;
      const title = f.title || (f.content ? stripHtml(f.content).substring(0, 60) : 'Untitled Note');
      const content = f.content ? stripHtml(f.content) : '';
      const owner = f.owner?.email || f.createdBy?.email || 'Unknown';
      const tags = typeof f.tags === 'string' ? f.tags : (Array.isArray(f.tags) ? f.tags.join(', ') : '');
      return {
        id: note.id,
        title,
        content,
        owner,
        state: f.state || 'unknown',
        createdAt: f.createdAt,
        tags,
      };
    });

    const summary = formattedNotes.length > 0
      ? `Found ${allNotes.length} notes total, showing ${formattedNotes.length}:\n\n` +
        formattedNotes.map((n, i) =>
          `${i + 1}. ${n.title}\n` +
          `   Owner: ${n.owner}\n` +
          `   State: ${n.state}\n` +
          `   Content: ${n.content.substring(0, 200)}${n.content.length > 200 ? '...' : ''}\n` +
          `   Tags: ${n.tags || 'None'}\n`
        ).join('\n')
      : 'No notes found.';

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