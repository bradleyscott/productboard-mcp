import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface UpdateObjectiveParams {
  id: string;
  name?: string;
  description?: string;
  status?: string;
  owner_email?: string;
  due_date?: string;
  period?: 'quarter' | 'year';
}

export class UpdateObjectiveTool extends BaseTool<UpdateObjectiveParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_objective_update',
      'Update an existing objective',
      {
        type: 'object',
        required: ['id'],
        properties: {
          id: {
            type: 'string',
            description: 'Objective ID to update',
          },
          name: {
            type: 'string',
            description: 'Objective name',
          },
          description: {
            type: 'string',
            description: 'Objective description',
          },
          status: {
            type: 'string',
            description: 'Objective status (e.g. "Upcoming", "In Progress", "Completed" — values are workspace-specific)',
          },
          owner_email: {
            type: 'string',
            format: 'email',
            description: 'Objective owner',
          },
          due_date: {
            type: 'string',
            format: 'date',
            description: 'Target completion date',
          },
          period: {
            type: 'string',
            enum: ['quarter', 'year'],
            description: 'Objective period',
          },
        },
      },
      {
        requiredPermissions: [Permission.OBJECTIVES_WRITE],
        minimumAccessLevel: AccessLevel.WRITE,
        description: 'Requires write access to objectives',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: UpdateObjectiveParams): Promise<unknown> {
    this.logger.info('Updating objective', { id: params.id });

    const { id, owner_email, ...rest } = params;

    if (Object.keys(rest).length === 0 && !owner_email) {
      return {
        success: false,
        error: 'No update fields provided',
      };
    }

    const fields: Record<string, unknown> = { ...rest };
    if (owner_email) fields.owner = { email: owner_email };

    const response = await this.apiClient.patch(`/entities/${id}`, { data: { fields } });

    return {
      success: true,
      data: response,
    };
  }
}