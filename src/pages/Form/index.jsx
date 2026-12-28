import { useLocation, useParams } from 'react-router-dom';
import { Loadable } from '../../components/ui';
import { useApi } from '../../lib/useApi';
import EntryEditor from './EntryEditor';

function EntryLoader({ id, draft }) {
  const request = useApi(async () => {
    const { parties, products, entries } = window.UserAPI;
    const [partyList, productList, entry] = await Promise.all([parties.list(), products.list(), id ? entries.get(Number(id)) : undefined]);
    return { partyList, productList, entry };
  });
  return <Loadable request={request}>{(data) => <EntryEditor {...data} draft={draft} />}</Loadable>;
}

export default function Form() {
  const { id } = useParams();
  const { key, state } = useLocation();
  const draft = id ? undefined : state?.draft;
  return <EntryLoader key={id ?? (draft ? key : 'new')} id={id} draft={draft} />;
}
