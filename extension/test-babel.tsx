import { Table } from "@heroui/react";
export function T() {
  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content>
          <Table.Header>
            <Table.Column>Type</Table.Column>
            <Table.Column>Time</Table.Column>
            <Table.Column>Status</Table.Column>
            <Table.Column>Error</Table.Column>
          </Table.Header>
          <Table.Body>
            <Table.Row><Table.Cell>OK</Table.Cell></Table.Row>
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}
