"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { AvatarImage } from "@/components/avatar";
import { Header } from "@/components/header";
import { elementLabel } from "@/components/layout-editor";
import {
  Button,
  ButtonLink,
  Dialog,
  ErrorNote,
  Field,
  Loading,
  Panel,
} from "@/components/ui";
import { api, type Element } from "@/lib/api/client";

const PICTURE_TYPES = "image/png,image/webp";

/** Uploads the form's image, saves it with the other fields, then refreshes the list. */
function useImageForm(
  key: string,
  save: (form: FormData, imageUrl: string) => Promise<unknown>,
) {
  const queries = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (form: FormData) =>
      save(form, await api.upload(form.get("image") as File)),
    onSuccess: () => queries.invalidateQueries({ queryKey: [key] }),
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    mutation.mutate(new FormData(form), { onSuccess: () => form.reset() });
  };
  return { mutation, onSubmit };
}

export default function Catalogue() {
  const avatars = useQuery({ queryKey: ["avatars"], queryFn: api.avatars });
  const elements = useQuery({ queryKey: ["elements"], queryFn: api.elements });
  const maps = useQuery({ queryKey: ["maps"], queryFn: api.maps });
  return (
    <>
      <Header />
      <main className="mx-auto grid max-w-6xl gap-8 px-5 py-10">
        <h1 className="text-4xl">Catalogue</h1>
        <Section title="Avatars" query={avatars} form={<AvatarForm />}>
          {avatars.data?.map((avatar) => (
            <li
              key={avatar.id}
              className="grid w-20 justify-items-center gap-1"
            >
              <AvatarImage url={avatar.imageUrl} size={48} />
              <span className="max-w-full truncate">{avatar.name}</span>
              <DeleteItem
                kind="avatar"
                label={avatar.name}
                picture={<AvatarImage url={avatar.imageUrl} size={64} />}
                queryKey="avatars"
                remove={() => api.deleteAvatar(avatar.id)}
              >
                People already using it keep it, but nobody can choose it again.
              </DeleteItem>
            </li>
          ))}
        </Section>
        <Section title="Elements" query={elements} form={<ElementForm />}>
          {elements.data?.map((element) => (
            <ElementItem key={element.id} element={element} />
          ))}
        </Section>
        <Section
          title="Maps"
          query={maps}
          form={
            <div className="grid content-start justify-items-start gap-3">
              <p>
                A map is a ready-made layout that people can start a space from.
              </p>
              <ButtonLink tone="primary" href="/admin/map">
                Build a map
              </ButtonLink>
            </div>
          }
        >
          {maps.data?.map((map) => (
            <li key={map.id} className="grid w-44 gap-1">
              {map.thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled
                <img
                  src={map.thumbnail}
                  alt=""
                  className="aspect-3/2 w-full object-cover"
                />
              ) : (
                <span className="block aspect-3/2 bg-floor" />
              )}
              <span className="wrap-anywhere">{map.name}</span>
            </li>
          ))}
        </Section>
      </main>
    </>
  );
}

type SectionProps = {
  title: string;
  query: { isPending: boolean; error: unknown; refetch: () => unknown };
  form: ReactNode;
  children: ReactNode;
};

function Section({ title, query, form, children }: SectionProps) {
  const id = useId();
  return (
    <Panel
      aria-labelledby={id}
      className="grid gap-6 md:grid-cols-[minmax(0,1fr)_18rem]"
    >
      <div className="grid content-start gap-4">
        <h2 id={id} className="text-3xl">
          {title}
        </h2>
        {query.isPending && <Loading />}
        <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
        <ul className="flex flex-wrap gap-4">{children}</ul>
      </div>
      {form}
    </Panel>
  );
}

function AvatarForm() {
  const { mutation, onSubmit } = useImageForm("avatars", (form, imageUrl) =>
    api.createAvatar({ name: String(form.get("name")), imageUrl }),
  );
  return (
    <form
      onSubmit={onSubmit}
      className="grid content-start gap-4"
      aria-label="Add an avatar"
    >
      <Field
        label="Avatar name"
        name="name"
        required
        maxLength={100}
        autoComplete="off"
      />
      <Field
        label="Avatar image"
        name="image"
        type="file"
        accept={PICTURE_TYPES}
        required
        hint="A walk sheet with 3 frames across and rows for down, left, right and up, such as 96 × 192 pixels. A single picture also works."
      />
      <Result mutation={mutation} label="Add avatar" />
    </form>
  );
}

function ElementForm() {
  const { mutation, onSubmit } = useImageForm("elements", (form, imageUrl) =>
    api.createElement({
      imageUrl,
      width: Number(form.get("width")),
      height: Number(form.get("height")),
      static: form.get("static") === "on",
    }),
  );
  return (
    <form
      onSubmit={onSubmit}
      className="grid content-start gap-4"
      aria-label="Add an element"
    >
      <Field
        label="Element image"
        name="image"
        type="file"
        accept={PICTURE_TYPES}
        required
        hint="32 pixels per tile."
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Width in tiles"
          name="width"
          type="number"
          min={1}
          max={1000}
          defaultValue={1}
          required
        />
        <Field
          label="Height in tiles"
          name="height"
          type="number"
          min={1}
          max={1000}
          defaultValue={1}
          required
        />
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name="static"
          className="size-5 accent-ink"
          defaultChecked
        />
        Blocks movement
      </label>
      <Result mutation={mutation} label="Add element" />
    </form>
  );
}

function Result({
  mutation,
  label,
}: {
  mutation: { error: unknown; isPending: boolean; isSuccess: boolean };
  label: string;
}) {
  return (
    <>
      <ErrorNote error={mutation.error} />
      <div className="flex items-center gap-3">
        <Button type="submit" tone="primary" disabled={mutation.isPending}>
          {label}
        </Button>
        <p role="status">
          {mutation.isPending
            ? "Uploading…"
            : mutation.isSuccess
              ? "Added."
              : ""}
        </p>
      </div>
    </>
  );
}

function ElementItem({ element }: { element: Element }) {
  const queries = useQueryClient();
  const replace = useMutation({
    mutationFn: async (file: File) =>
      api.updateElement(element.id, await api.upload(file)),
    onSuccess: () => queries.invalidateQueries({ queryKey: ["elements"] }),
  });
  const label = elementLabel(element);
  return (
    <li className="grid w-32 content-between justify-items-center gap-2 text-center text-sm">
      {/* eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled */}
      <img
        crossOrigin="anonymous" // The map asks for the same picture this way.
        src={element.imageUrl}
        alt=""
        className="h-16 max-w-full object-contain"
      />
      <span>{label}</span>
      <label className="cursor-pointer underline underline-offset-4 has-focus-visible:outline-3 has-focus-visible:outline-offset-4">
        {replace.isPending ? "Uploading…" : "Replace image"}
        <span className="sr-only"> of {label}</span>
        <input
          type="file"
          accept={PICTURE_TYPES}
          className="sr-only"
          disabled={replace.isPending}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) replace.mutate(file);
            event.target.value = "";
          }}
        />
      </label>
      <DeleteItem
        kind="element"
        label={label}
        picture={
          // eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled
          <img
            crossOrigin="anonymous"
            src={element.imageUrl}
            alt=""
            className="max-h-32 max-w-full justify-self-start"
          />
        }
        queryKey="elements"
        remove={() => api.deleteElement(element.id)}
      >
        Maps and spaces already using it keep it, but it cannot be placed again.
        Its image can no longer be replaced either, so fix a bad one first.
      </DeleteItem>
      <ErrorNote error={replace.error} />
    </li>
  );
}

type DeleteItemProps = {
  kind: "avatar" | "element";
  label: string;
  picture: ReactNode;
  queryKey: string;
  remove: () => Promise<unknown>;
  children: ReactNode;
};

function DeleteItem({
  kind,
  label,
  picture,
  queryKey,
  remove,
  children,
}: DeleteItemProps) {
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: remove,
    onSuccess: () => {
      setOpen(false);
      return queries.invalidateQueries({ queryKey: [queryKey] });
    },
  });
  const close = () => {
    setOpen(false);
    mutation.reset();
  };
  return (
    <>
      <button
        type="button"
        className="cursor-pointer text-sm text-danger underline underline-offset-4"
        onClick={() => setOpen(true)}
      >
        Delete<span className="sr-only"> {label}</span>
      </button>
      <Dialog
        title={`Delete ${label}?`}
        open={open}
        onClose={close}
        busy={mutation.isPending}
      >
        {picture}
        <p>{children} This cannot be undone.</p>
        <ErrorNote error={mutation.error} />
        <div className="flex gap-3">
          <Button
            tone="danger"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            Delete {kind}
          </Button>
          <Button disabled={mutation.isPending} onClick={close}>
            Keep {kind}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
