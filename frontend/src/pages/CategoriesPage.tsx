import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import { CategoriesApi, apiError } from '../api';
import type { Category } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { EmptyState, Spinner } from '../components/ui';

export default function CategoriesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManage = user?.role !== 'EMPLOYEE';

  const [name, setName] = useState('');
  const [color, setColor] = useState('#6366f1');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  const [editing, setEditing] = useState<Category | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Category | null>(null);

  const { data: categories = [], isLoading } = useQuery({
    queryKey: ['categories'],
    queryFn: CategoriesApi.list,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      CategoriesApi.create({ name, color, description: description || undefined }),
    onSuccess: () => {
      setName('');
      setDescription('');
      setColor('#6366f1');
      invalidate();
    },
    onError: (e) => setError(apiError(e, 'Could not create category')),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      CategoriesApi.update(editing!.id, {
        name: editName,
        color: editColor,
      }),
    onSuccess: () => {
      setEditing(null);
      invalidate();
    },
    onError: (e) => setError(apiError(e, 'Could not update category')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => CategoriesApi.remove(id),
    onSuccess: invalidate,
    onError: (e) => setError(apiError(e, 'Could not delete category')),
    onSettled: () => setPendingDelete(null),
  });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Categories</h1>
          <p className="muted">
            Group tasks by type and color-code them across the board.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {canManage && (
        <section className="card">
          <div className="card-header">
            <h2>
              <Plus size={16} /> New category
            </h2>
          </div>
          <div className="card-body">
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) createMutation.mutate();
              }}
            >
              <div className="field">
                <label>Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Research"
                />
              </div>
              <div className="field field-color">
                <label>Color</label>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                />
              </div>
              <div className="field field-grow">
                <label>Description</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <button
                className="btn btn-primary"
                disabled={!name.trim() || createMutation.isPending}
              >
                Add category
              </button>
            </form>
          </div>
        </section>
      )}

      <div className="section">
        {isLoading ? (
          <Spinner />
        ) : categories.length === 0 ? (
          <EmptyState title="No categories yet">
            Create a category to color-code work.
          </EmptyState>
        ) : (
          <div className="category-grid">
            {categories.map((c) => (
              <div key={c.id} className="card category-card">
                <div className="card-body">
                  {editing?.id === c.id ? (
                    <div className="edit-category">
                      <input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <input
                        type="color"
                        value={editColor}
                        onChange={(e) => setEditColor(e.target.value)}
                      />
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => updateMutation.mutate()}
                        disabled={updateMutation.isPending}
                      >
                        Save
                      </button>
                      <button
                        className="btn-icon"
                        onClick={() => setEditing(null)}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="category-card-top">
                        <span
                          className="category-swatch"
                          style={{ background: c.color }}
                        >
                          <Tag size={14} />
                        </span>
                        <div>
                          <div className="category-name">{c.name}</div>
                          <div className="muted small">
                            {c._count?.tasks ?? 0} task
                            {c._count?.tasks === 1 ? '' : 's'}
                          </div>
                        </div>
                        {canManage && (
                          <div className="category-actions">
                            <button
                              className="btn-icon"
                              onClick={() => {
                                setEditing(c);
                                setEditName(c.name);
                                setEditColor(c.color);
                              }}
                              title="Edit"
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              className="btn-icon danger"
                              title="Delete"
                              onClick={() => setPendingDelete(c)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </div>
                      {c.description && (
                        <p className="muted small">{c.description}</p>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete category?"
        message={
          pendingDelete
            ? `Delete the "${pendingDelete.name}" category? Tasks in it will become uncategorized. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete category"
        danger
        busy={deleteMutation.isPending}
        onConfirm={() => {
          if (pendingDelete) deleteMutation.mutate(pendingDelete.id);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
