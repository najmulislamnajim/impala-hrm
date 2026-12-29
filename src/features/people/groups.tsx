"use client";

import { Lock, Pencil, Plus, Users } from "lucide-react";
import { FormButton, type Field, type Values } from "@/components/kit/form";
import { Faces, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Panel } from "@/components/kit/page";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";

const FIELDS: Field[] = [{ name: "name", label: "Name", required: true, wide: true }, { name: "memberIds", label: "Members", type: "people", wide: true }, { name: "private", label: "Private group", type: "switch", wide: true, hint: "Only members and administrators can see it" }];
export function Groups() {
  const [me, org] = [useMe(), useOrg()];
  const q = api.admin.groups.useQuery();
  const save = api.admin.saveGroup.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, name: v.name, private: v.private, memberIds: v.memberIds });
  return (
    <Panel title="Groups" hint="Teams that work across departments" action={<FormButton size="sm" title="New group" fields={FIELDS} initial={{ memberIds: [me.id] }} onSubmit={send()}><Plus />New group</FormButton>}>
      <Load q={q}>{(rows) => !rows.length ? <Empty icon={Users} title="No groups yet" /> : <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rows.map((g) => <li key={g.id} className="flex flex-col gap-3 rounded-2xl border p-4"><div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{g.name}</p><p className="text-xs text-muted-foreground">{plural(g.memberIds.length, "member")}{g.ownerId && `, led by ${org.nameOf(g.ownerId)}`}</p></div>{g.private && <Chip><Lock className="size-3" />Private</Chip>}</div><div className="flex items-center justify-between"><Faces ids={g.memberIds} />{(g.ownerId === me.id || me.can("admin.settings")) && <FormButton size="icon-sm" variant="ghost" title="Edit group" fields={FIELDS} initial={g} onSubmit={send(g.id)}><Pencil /><span className="sr-only">Edit {g.name}</span></FormButton>}</div></li>)}</ul>}</Load>
    </Panel>
  );
}
