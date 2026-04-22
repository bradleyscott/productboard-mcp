import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface CreateNoteParams {
  name: string;
  content?: string;
  customer_email?: string;
  company_id?: string;
  source_system?: string;
  source_record_id?: string;
  source_url?: string;
  tags?: string[];
  feature_ids?: string[];
  note_type?: 'textNote' | 'conversationNote';
  owner_email?: string;
}

export class CreateNoteTool extends BaseTool<CreateNoteParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_note_create',
      'Create a customer feedback note',
      {
        type: 'object',
        required: ['name'],
        properties: {
          name: {
            type: 'string',
            description: 'Note title / name (required)',
          },
          content: {
            type: 'string',
            description: 'Note content (plain text or HTML)',
          },
          customer_email: {
            type: 'string',
            format: 'email',
            description: 'Customer email address (links a user to the note)',
          },
          company_id: {
            type: 'string',
            description: 'Company UUID to link to the note (use instead of customer_email when the customer is a company)',
          },
          source_system: {
            type: 'string',
            description: 'External source system name (e.g. "zendesk", "intercom", "salesforce")',
          },
          source_record_id: {
            type: 'string',
            description: 'Record identifier in the external source system',
          },
          source_url: {
            type: 'string',
            description: 'URL to the record in the external source system',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Tags for categorization',
          },
          feature_ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Feature UUIDs to link this note to',
          },
          note_type: {
            type: 'string',
            enum: ['textNote', 'conversationNote'],
            description: 'Note type (default: textNote)',
          },
          owner_email: {
            type: 'string',
            format: 'email',
            description: 'Email of the Productboard member who owns this note',
          },
        },
      },
      {
        requiredPermissions: [Permission.NOTES_WRITE],
        minimumAccessLevel: AccessLevel.WRITE,
        description: 'Requires write access to notes',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: CreateNoteParams): Promise<unknown> {
    this.logger.info('Creating note (v2)');

    const toHtml = (text: string) =>
      text.startsWith('<') ? text : `<p>${text}</p>`;

    // Build fields object
    const fields: Record<string, unknown> = {
      name: params.name,
    };

    if (params.content) {
      fields.content = toHtml(params.content);
    }

    if (params.owner_email) {
      fields.owner = { email: params.owner_email };
    }

    if (params.tags && params.tags.length > 0) {
      fields.tags = params.tags.map((t) => ({ name: t }));
    }

    // Build relationships array
    const relationships: Array<Record<string, unknown>> = [];

    if (params.customer_email) {
      relationships.push({
        type: 'customer',
        target: { type: 'user', email: params.customer_email },
      });
    }

    if (params.company_id) {
      relationships.push({
        type: 'customer',
        target: { type: 'company', id: params.company_id },
      });
    }

    if (params.feature_ids && params.feature_ids.length > 0) {
      for (const featureId of params.feature_ids) {
        relationships.push({
          type: 'link',
          target: { type: 'link', id: featureId },
        });
      }
    }

    // Build metadata
    const metadata: Record<string, unknown> = {};
    if (params.source_system || params.source_record_id || params.source_url) {
      const source: Record<string, string> = {};
      if (params.source_system) source.system = params.source_system;
      if (params.source_record_id) source.recordId = params.source_record_id;
      if (params.source_url) source.url = params.source_url;
      metadata.source = source;
    }

    // Assemble request body
    const noteData: Record<string, unknown> = {
      type: params.note_type ?? 'textNote',
      fields,
    };

    if (relationships.length > 0) {
      noteData.relationships = relationships;
    }

    if (Object.keys(metadata).length > 0) {
      noteData.metadata = metadata;
    }

    const response = await this.apiClient.post(
      '/notes',
      { data: noteData },
      { baseURL: 'https://api.productboard.com/v2' }
    );

    return {
      success: true,
      data: response,
    };
  }
}
