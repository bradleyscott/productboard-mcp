import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ReleaseStatusUpdateParams {
  id: string;
  status: string;
  release_notes?: string;
  actual_date?: string;
}

export class ReleaseStatusUpdateTool extends BaseTool<ReleaseStatusUpdateParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_release_status_update',
      'Update release status and publish release notes',
      {
        type: 'object',
        required: ['id', 'status'],
        properties: {
          id: {
            type: 'string',
            description: 'Release ID',
          },
          status: {
            type: 'string',
            description: 'New release status (workspace-specific values, e.g. "Planned", "Released")',
          },
          release_notes: {
            type: 'string',
            description: 'Release notes (required when status is "released")',
          },
          actual_date: {
            type: 'string',
            format: 'date',
            description: 'Actual release date (for released status)',
          },
        },
      },
      {
        requiredPermissions: [Permission.RELEASES_WRITE],
        minimumAccessLevel: AccessLevel.WRITE,
        description: 'Requires write access to releases',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: ReleaseStatusUpdateParams): Promise<unknown> {
    this.logger.info('Updating release status', {
      id: params.id,
      status: params.status
    });

    const fields: Record<string, unknown> = {
      state: { name: params.status },
    };
    if (params.release_notes) fields.release_notes = params.release_notes;
    if (params.actual_date) fields.release_date = params.actual_date;

    const response = await this.apiClient.patch(`/entities/${params.id}`, {
      data: { fields },
    });

    return {
      success: true,
      data: response,
    };
  }
}