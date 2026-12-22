import type { ClientWithCount } from "../data/queries";
export const StyleGallery = ({ client }: { client: ClientWithCount }) => <p>{client.name}</p>;
