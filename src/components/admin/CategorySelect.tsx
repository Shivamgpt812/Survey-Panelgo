import React, { useState, useEffect } from 'react';
import { Plus, X, Check } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';

const FALLBACK_CATEGORIES = [
  'Technology',
  'Food & Beverage',
  'Entertainment',
  'Health & Fitness',
  'Travel',
  'Finance',
  'Other',
];

const ADD_NEW_SENTINEL = '__add_new__';

interface CategoryItem {
  id?: string;
  name: string;
  isCustom?: boolean;
}

interface CategorySelectProps {
  value: string;
  onChange: (category: string) => void;
  label?: string;
}

const CategorySelect: React.FC<CategorySelectProps> = ({
  value,
  onChange,
  label = 'Category',
}) => {
  const { token } = useAuth();
  const { addToast } = useToast();

  const [categories, setCategories] = useState<string[]>(FALLBACK_CATEGORIES);
  const [addingNew, setAddingNew] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ categories: CategoryItem[] }>('/api/categories', token || undefined)
      .then((res) => {
        if (!cancelled && Array.isArray(res.categories) && res.categories.length > 0) {
          setCategories(res.categories.map((c) => c.name));
        }
      })
      .catch(() => {
        /* keep fallback categories */
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Ensure current value always appears as a selectable option even if it came from an older survey
  const optionList = React.useMemo(() => {
    if (value && !categories.some((c) => c.toLowerCase() === value.toLowerCase())) {
      return [...categories, value];
    }
    return categories;
  }, [categories, value]);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selected = e.target.value;
    if (selected === ADD_NEW_SENTINEL) {
      setAddingNew(true);
      setNewCategoryName('');
      return;
    }
    onChange(selected);
  };

  const handleSaveNewCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (trimmed.length < 2) {
      addToast('Category name must be at least 2 characters.', 'warning');
      return;
    }
    if (!token) {
      addToast('Authentication required to save category.', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await apiPost<{ category: CategoryItem; categories: CategoryItem[] }>(
        '/api/categories',
        { name: trimmed },
        token
      );
      if (Array.isArray(res.categories) && res.categories.length > 0) {
        setCategories(res.categories.map((c) => c.name));
      } else if (!categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
        setCategories((prev) => [...prev, trimmed]);
      }
      const savedName = res.category?.name || trimmed;
      onChange(savedName);
      setAddingNew(false);
      setNewCategoryName('');
      addToast(`Category "${savedName}" saved to database!`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to save category', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <label className="font-outfit font-semibold text-sm text-navy mb-2 block">{label}</label>
      <select
        value={addingNew ? ADD_NEW_SENTINEL : value}
        onChange={handleSelectChange}
        className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
      >
        {optionList.map((cat) => (
          <option key={cat} value={cat}>
            {cat}
          </option>
        ))}
        <option value={ADD_NEW_SENTINEL}>+ Add New Category...</option>
      </select>

      {addingNew && (
        <div className="mt-2 flex items-center gap-2">
          <input
            type="text"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                void handleSaveNewCategory();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setAddingNew(false);
                setNewCategoryName('');
              }
            }}
            placeholder="New category name..."
            autoFocus
            maxLength={60}
            className="flex-1 min-w-0 px-3 py-2 bg-white border-2 border-navy rounded-xl font-jakarta text-sm text-navy focus:outline-none focus:shadow-[3px_3px_0_#7B61FF]"
          />
          <button
            type="button"
            onClick={() => void handleSaveNewCategory()}
            disabled={saving}
            title="Save Category"
            className="px-3 py-2 bg-violet text-white border-2 border-navy rounded-xl font-outfit font-bold text-xs flex items-center gap-1 hover:bg-violet-dark disabled:opacity-60 shrink-0"
          >
            {saving ? (
              <span>...</span>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <Check className="w-3.5 h-3.5 hidden sm:inline" />
                Add
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setAddingNew(false);
              setNewCategoryName('');
            }}
            title="Cancel"
            className="p-2 bg-white text-navy border-2 border-navy rounded-xl hover:bg-pink/40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export default CategorySelect;
