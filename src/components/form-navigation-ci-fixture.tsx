"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

export function FormNavigationCiFixture() {
  const router = useRouter();
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: 24 }}>
      <h1>Fixture CI — protection des formulaires</h1>
      <form aria-label="Formulaire de test" onSubmit={event => event.preventDefault()}>
        <label>
          Nom de test
          <input name="name" aria-label="Nom de test" defaultValue="" />
        </label>
        <label>
          Type
          <select name="kind" aria-label="Type">
            <option value="a" defaultValue="a">Type A</option>
            <option value="b">Type B</option>
          </select>
        </label>
        <label>
          <input type="checkbox" name="confirmed" aria-label="Confirmation" />
          Confirmation
        </label>
        <label>
          Fichier
          <input type="file" name="attachment" aria-label="Fichier" />
        </label>
      </form>
      <nav aria-label="Actions de test">
        <Link href="/login">Lien interne vers connexion</Link>
        <button type="button" onClick={() => router.push("/login")}>Navigation impérative</button>
        <a href="https://example.com" target="_blank" rel="noreferrer">Lien externe</a>
      </nav>
    </main>
  );
}
