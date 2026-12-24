# What you see in each viewer

Each viewer shows one side of the same model, in the terms of its own field. This page says where to
look, what should be there, and what stays empty because the model has nothing for it. The
[content checks](../tools/demo/test/content.spec.ts) compare the pages with the model.

## DomainMap

The model in its own terms, and the place to start: domains, components and how they talk, flows,
contracts, data and deployments. **Inventory** lists every component with its technologies.

## LikeC4

The same components as diagrams to zoom through: the landscape, one diagram for each domain, one for
what surrounds each component, one for each environment and flow. A large model has no diagram with
all components at once.

## Structurizr

[C4](https://c4model.com) diagrams: systems, what is inside them, flows step by step, and for each
environment what runs where. When the model has views of its own, only those are there.

- What several environments share, such as a cloud account, is in the diagram of each of them.
- A model without environments has no deployment diagram.

## ArchiPulse

The model as an architect's inventory, in the terms of ArchiMate, a standard notation.
"Application" means a system or component here.

| Page                                     | What should be there                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Landscape by Domain                      | Every system and component, in the column of its domain; "Uncategorized" are those without one.                                                               |
| Technology Stack                         | A row for each application. The first columns are languages, frameworks and products that it uses, then come the servers, clusters and namespaces it runs on. |
| Technology Catalogue                     | The same the other way round: each technology and server, and the applications that use it.                                                                   |
| Process–App Usage                        | The flows of the model, and which applications take part in each.                                                                                             |
| Dependency Graph                         | Who calls whom. Choose an application to see only what is around it.                                                                                          |
| Application Dashboard                    | How many applications have which owner, lifecycle, domain and so on. "(unset)" are those for which the model does not say.                                    |
| Capability Tree, Landscape by Capability | Nothing: OECM does not describe business capabilities.                                                                                                        |
| Diagram List                             | The diagrams of the model, or generated ones for the landscape, systems, domains, environments and flows.                                                     |

The colours of Landscape by Domain are for a "Business Criticality" that OECM does not have, so all
are the same; choose "Lifecycle Status" at the top for the one that it does.

## Archi

The same ArchiMate model as a report of the free modelling tool: the tree of all elements on the left,
the diagrams, and for each element its properties and relations. The technologies are under
"Technology & Physical".

## Backstage

A developer portal: components, their owners, systems and domains, what they depend on, and their
APIs. **APIs** in the menu lists every contract that the model holds, with its definition. The tags of a
component are its technologies. "Home", "Create" and "Docs" belong to Backstage, and show nothing of
the model.

## Swagger UI, AsyncAPI, GraphQL Voyager

One contract at a time, chosen in the header: the HTTP operations with their data, the messages of a
channel, or the types of a GraphQL schema as a graph. Voyager starts from what can be queried; the
list at the bottom changes to the mutations. They are missing when the model has no such contract.

## bpmn.io

The flows as process diagrams, one at a time. Above each step is who does it, and after an arrow, with
whom. A long flow starts at its left end; drag to go on.

## DBML

The tables of one data store, or of one snapshot of it, with columns, keys and references. Point at a
column for the rest of what is known of it.

## Marquez

Which component reads and writes which data. It opens on the graph around one component: these are
"jobs" here, and stores and tables are "datasets". **Datasets** lists all of them, by store and name.
Runs, their duration and quality stay empty, since the model describes a system and does not measure
it.
