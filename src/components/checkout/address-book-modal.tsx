"use client";

import { type ReactNode, useState, useEffect, useId, useRef } from "react";
import {
    useMutation,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import type { LucideIcon } from "lucide-react";
import {
    Building2,
    Check,
    ChevronLeft,
    CircleAlert,
    Home,
    Loader2,
    MapPin,
    Maximize2,
    Minimize2,
    Pencil,
    Phone,
    Plus,
    RefreshCcw,
    Star,
    Trash2,
    UserRound,
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AddressSuggestion } from "@/lib/apple-address-search";

import {
    AddressCascader,
    type Location,
} from "./address-cascader";
import { DeliveryAddressAutocomplete } from "./delivery-address-autocomplete";
import { useAddressAutocompleteCopy } from "./address-autocomplete-copy";
import { addressBookQueryOptions } from "./address-book-query";

const LocationMap = dynamic(() => import("./location-map").then((module) => module.LocationMap), {
    ssr: false,
});

const formSchema = z.object({
    name: z.string().trim().min(2, "Nhập họ và tên"),
    phone: z
        .string()
        .trim()
        .min(9, "Số điện thoại chưa đúng")
        .max(15, "Số điện thoại chưa đúng")
        .refine(
            (value) => /^[0-9+\s().-]+$/.test(value),
            "Số điện thoại chưa đúng"
        ),
    address: z.string().trim().min(3, "Nhập số nhà và tên đường"),
    location: z
        .object({
            province: z.any().optional(),
            district: z.any().optional(),
            ward: z.any().optional(),
        })
        .refine(
            (value) =>
                Boolean(value.province && value.ward),
            {
                message: "Chọn đầy đủ tỉnh và phường",
            }
        ),
    mapCoordinates: z.object({
        lat: z.number().optional(),
        lng: z.number().optional(),
    }),
    addressType: z.enum(["home", "office"]),
    isDefault: z.boolean(),
});

const quickEditSchema = formSchema.extend({
    name: z.string(),
    phone: z.string(),
});

type FormValues = z.infer<typeof formSchema>;
type DeliveryCoordinates = NonNullable<AddressSuggestion["coordinates"]>;

export type Address = {
    id: string;
    name: string;
    phone: string;
    address: string;
    provinceId: string;
    provinceName: string;
    districtId: string;
    districtName: string;
    wardId: string;
    wardName: string;
    latitude?: number | null;
    longitude?: number | null;
    isDefault: boolean;
};

export type AddressPayload = Omit<Address, "id">;
type AddressSaveInput =
    | { id: null; payload: AddressPayload }
    | { id: string; payload: Partial<AddressPayload> };

export type QuickAddressEdit = {
    address: Address;
    startExpanded: boolean;
};

type AddressBookModalProps = {
    selectedAddressId?: string | null;
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    showMap?: boolean;
} & (
    | { onSelectAddress: (address: Address) => void; quickEdit?: QuickAddressEdit | null; draft?: never }
    | { draft: { value?: AddressPayload; onConfirm: (address: AddressPayload) => void }; quickEdit?: never; onSelectAddress?: never }
);

const emptyAddressForm: FormValues = {
    name: "",
    phone: "",
    address: "",
    location: {},
    mapCoordinates: {},
    addressType: "home",
    isDefault: false,
};

function getAddressFormValues(address: AddressPayload): FormValues {
    return {
        ...emptyAddressForm,
        name: address.name,
        phone: address.phone,
        address: address.address,
        isDefault: address.isDefault,
        location: {
            province: {
                location_id: address.provinceId,
                name: address.provinceName,
            } as Location,
            district: address.districtId ? {
                location_id: address.districtId,
                name: address.districtName,
            } as Location : undefined,
            ward: {
                location_id: address.wardId,
                name: address.wardName,
            } as Location,
        },
        mapCoordinates: {
            lat: address.latitude ?? undefined,
            lng: address.longitude ?? undefined,
        },
    };
}

type FormRowProps = {
    icon: LucideIcon;
    children: ReactNode;
    error?: string;
};

const addressInputClass = "h-12 min-w-0 border-0 bg-transparent px-0 text-[15px] shadow-none outline-none placeholder:text-muted-foreground/50 focus-visible:ring-0 focus-visible:border-0 aria-invalid:ring-0 aria-invalid:border-0";

function FormRow({
    icon: Icon,
    children,
    error,
}: FormRowProps) {
    return (
        <div className="space-y-1.5">
            <div
                className={cn(
                    "flex min-h-12 items-center gap-3 rounded-[12px] border bg-white px-3.5 transition-colors",
                    error
                        ? "border-destructive focus-within:ring-2 focus-within:ring-destructive/20"
                        : "border-border/90 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10"
                )}
            >
                <Icon
                    className={cn(
                        "h-[18px] w-[18px] shrink-0 transition-colors",
                        error
                            ? "text-destructive"
                            : "text-muted-foreground/70"
                    )}
                />

                <div className="min-w-0 flex-1">{children}</div>
            </div>

            {error && (
                <p className="px-1 text-xs font-medium text-destructive">
                    {error}
                </p>
            )}
        </div>
    );
}

function formatPhone(phone: string) {
    const normalized = phone.replace(/\s/g, "");

    if (normalized.startsWith("+84")) {
        return `(+84) ${normalized.slice(3)}`;
    }

    if (normalized.startsWith("0")) {
        return `(+84) ${normalized.slice(1)}`;
    }

    return phone;
}

export function AddressBookModal({
    onSelectAddress,
    selectedAddressId,
    isOpen,
    onOpenChange,
    quickEdit,
    showMap: enableMap = true,
    draft,
}: AddressBookModalProps) {
    const queryClient = useQueryClient();
    const t = useTranslations("Checkout");
    const addressCopy = useAddressAutocompleteCopy();
    const mapId = useId();
    const streetId = useId();

    const showMap = enableMap && !draft;
    const initialAddress = draft?.value ?? quickEdit?.address;
    const [view, setView] = useState<"list" | "form">(quickEdit || draft ? "form" : "list");
    const [editingId, setEditingId] = useState<string | null>(quickEdit?.address.id ?? null);
    const [isMapExpanded, setIsMapExpanded] = useState(showMap && (quickEdit?.startExpanded ?? false));
    const [manualGeocodeLocation, setManualGeocodeLocation] = useState<{
        provinceName: string;
        wardName: string;
    } | null>(null);
    const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);
    const [isRequestingCurrentLocation, setIsRequestingCurrentLocation] = useState(false);
    const [hasAutocompletePin, setHasAutocompletePin] = useState(false);
    const [currentLocationError, setCurrentLocationError] = useState<string | null>(null);
    const [hasDeliveryPin, setHasDeliveryPin] = useState(
        quickEdit?.address.latitude != null && quickEdit.address.longitude != null
    );
    const reverseRequestRef = useRef(0);

    const form = useForm<FormValues>({
        resolver: zodResolver(quickEdit ? quickEditSchema : formSchema),
        mode: "onTouched",
        defaultValues: initialAddress ? getAddressFormValues(initialAddress) : emptyAddressForm,
    });

    const {
        register,
        watch,
        setValue,
        getValues,
        handleSubmit,
        reset,
        formState: { errors },
    } = form;

    const resetForm = () => {
        reset(emptyAddressForm);

        reverseRequestRef.current += 1;
        setIsReverseGeocoding(false);
        setManualGeocodeLocation(null);
        setIsRequestingCurrentLocation(false);
        setHasAutocompletePin(false);
        setCurrentLocationError(null);
        setHasDeliveryPin(false);
        setEditingId(null);
        setIsMapExpanded(false);
    };

    const handleDialogChange = (open: boolean) => {
        if (!open) {
            setView("list");
            resetForm();
        }

        onOpenChange(open);
    };

    const handleBack = () => {
        setView("list");
        resetForm();
    };

    const {
        data: savedAddresses,
        isLoading,
        isError,
        refetch,
    } = useQuery({ ...addressBookQueryOptions, enabled: !draft });
    const addresses = draft ? [] : savedAddresses ?? [];

    const geocodeQuery = useQuery<{
        success: boolean;
        data: { lat: number; lng: number; displayName: string | null };
    }>({
        queryKey: [
            "location-geocode",
            manualGeocodeLocation?.provinceName,
            manualGeocodeLocation?.wardName,
        ],
        queryFn: async ({ signal }) => {
            const response = await fetch(
                `/api/locations/geocode?province=${encodeURIComponent(manualGeocodeLocation!.provinceName)}&ward=${encodeURIComponent(manualGeocodeLocation!.wardName)}`,
                { signal }
            );
            const result = await response.json();
            if (!response.ok || !result.success) {
                throw new Error(result.message || "Không tìm thấy vị trí trên bản đồ");
            }
            return result;
        },
        enabled: showMap && Boolean(manualGeocodeLocation),
        staleTime: 7 * 24 * 60 * 60_000,
        refetchOnWindowFocus: false,
        retry: false,
    });

    useEffect(() => {
        if (!manualGeocodeLocation || !geocodeQuery.data?.data) return;

        setValue(
            "mapCoordinates",
            {
                lat: geocodeQuery.data.data.lat,
                lng: geocodeQuery.data.data.lng,
            },
            { shouldDirty: true, shouldValidate: true }
        );
        setManualGeocodeLocation(null);
    }, [geocodeQuery.data, manualGeocodeLocation, setValue]);

    useEffect(() => {
        if (!manualGeocodeLocation || !geocodeQuery.isError) return;
        toast.error(
            geocodeQuery.error instanceof Error
                ? geocodeQuery.error.message
                : "Không tìm thấy vị trí trên bản đồ"
        );
        setManualGeocodeLocation(null);
    }, [geocodeQuery.error, geocodeQuery.isError, manualGeocodeLocation]);

    useEffect(() => {
        if (isOpen && !isLoading && !isError && addresses.length === 0 && view === "list") {
            setView("form");
        }
    }, [isOpen, isLoading, isError, addresses.length, view]);

    const saveMutation = useMutation({
        mutationFn: async ({ id, payload }: AddressSaveInput): Promise<Address> => {
            const url = id
                ? `/api/user/addresses/${id}`
                : "/api/user/addresses";

            const response = await fetch(url, {
                method: id ? "PUT" : "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                throw new Error("Failed to save address");
            }

            const result = await response.json();
            if (!result.data?.id) throw new Error("Failed to save address");
            return result.data;
        },

        onMutate: async ({ id, payload }) => {
            await queryClient.cancelQueries({ queryKey: ["user-addresses"] });
            const previousAddresses = queryClient.getQueryData<Address[]>(["user-addresses"]);

            if (id) {
                queryClient.setQueryData<Address[]>(["user-addresses"], (old = []) =>
                    old.map((item) =>
                        item.id === id
                            ? {
                                ...item,
                                ...payload,
                                isDefault: payload.isDefault ? true : (payload.isDefault === false ? false : item.isDefault),
                            }
                            : payload.isDefault
                                ? { ...item, isDefault: false }
                                : item
                    )
                );
            }

            return { previousAddresses };
        },

        onError: (_err, _variables, context) => {
            if (context?.previousAddresses) {
                queryClient.setQueryData(["user-addresses"], context.previousAddresses);
            }
            toast.error("Không thể lưu địa chỉ");
        },

        onSuccess: (savedAddress, variables) => {
            toast.success(
                variables.id
                    ? "Đã cập nhật địa chỉ"
                    : "Đã thêm địa chỉ"
            );

            queryClient.setQueryData<Address[]>(["user-addresses"], (old = []) => {
                const addresses = old.map((address) => address.id === savedAddress.id
                    ? savedAddress
                    : savedAddress.isDefault ? { ...address, isDefault: false } : address);
                return old.some(({ id }) => id === savedAddress.id) ? addresses : [...addresses, savedAddress];
            });
            handleSelect(savedAddress);
        },

        onSettled: () => {
            queryClient.invalidateQueries({
                queryKey: ["user-addresses"],
            });
        },
    });

    const deleteMutation = useMutation({
        mutationFn: async (id: string) => {
            const response = await fetch(
                `/api/user/addresses/${id}`,
                {
                    method: "DELETE",
                }
            );

            if (!response.ok) {
                throw new Error("Failed to delete address");
            }

            return response.json();
        },

        onMutate: async (deletedId: string) => {
            await queryClient.cancelQueries({ queryKey: ["user-addresses"] });
            const previousAddresses = queryClient.getQueryData<Address[]>(["user-addresses"]);

            queryClient.setQueryData<Address[]>(["user-addresses"], (old = []) =>
                old.filter((item) => item.id !== deletedId)
            );

            return { previousAddresses };
        },

        onError: (_err, _deletedId, context) => {
            if (context?.previousAddresses) {
                queryClient.setQueryData(["user-addresses"], context.previousAddresses);
            }
            toast.error("Không thể xóa địa chỉ");
        },

        onSuccess: () => {
            toast.success("Đã xóa địa chỉ");
        },

        onSettled: () => {
            queryClient.invalidateQueries({
                queryKey: ["user-addresses"],
            });
        },
    });

    const setDefaultMutation = useMutation({
        mutationFn: async (id: string) => {
            const response = await fetch(
                `/api/user/addresses/${id}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        isDefault: true,
                    }),
                }
            );

            if (!response.ok) {
                throw new Error("Failed to set default address");
            }

            return response.json();
        },

        onMutate: async (defaultId: string) => {
            await queryClient.cancelQueries({ queryKey: ["user-addresses"] });
            const previousAddresses = queryClient.getQueryData<Address[]>(["user-addresses"]);

            queryClient.setQueryData<Address[]>(["user-addresses"], (old = []) =>
                old.map((item) => ({
                    ...item,
                    isDefault: item.id === defaultId,
                }))
            );

            return { previousAddresses };
        },

        onError: (_err, _defaultId, context) => {
            if (context?.previousAddresses) {
                queryClient.setQueryData(["user-addresses"], context.previousAddresses);
            }
            toast.error("Không thể cập nhật địa chỉ");
        },

        onSuccess: () => {
            toast.success("Đã đặt làm địa chỉ mặc định");
        },

        onSettled: () => {
            queryClient.invalidateQueries({
                queryKey: ["user-addresses"],
            });
        },
    });

    const onSubmit = (data: FormValues) => {
        if (isLocationBusy || saveMutation.isPending) return;

        const { lat, lng } = data.mapCoordinates;
        if (showMap && (!hasDeliveryPin || lat == null || lng == null)) {
            toast.error("Vui lòng chọn vị trí giao hàng trên bản đồ.");
            return;
        }

        const savedAddress = showMap ? undefined : addresses.find(({ id }) => id === editingId);
        const locationChanged = savedAddress && (
            savedAddress.address.trim() !== data.address ||
            savedAddress.provinceId !== data.location.province.location_id ||
            savedAddress.wardId !== data.location.ward.location_id
        );
        const deliveryDetails = {
            address: data.address,
            provinceId: String(data.location.province.location_id),
            provinceName: data.location.province.name,
            districtId: String(data.location.district?.location_id || data.location.ward?.parent_id || "0"),
            districtName: data.location.district?.name || "",
            wardId: String(data.location.ward.location_id),
            wardName: data.location.ward.name,
            ...(showMap && { latitude: lat, longitude: lng }),
            ...(locationChanged && { latitude: null, longitude: null }),
        };
        const addressPayload = {
            ...deliveryDetails,
            name: data.name,
            phone: data.phone,
            isDefault: data.isDefault,
        };

        if (draft) {
            draft.onConfirm(addressPayload);
            handleDialogChange(false);
            return;
        }

        saveMutation.mutate(quickEdit ? {
            id: quickEdit.address.id,
            payload: {
                ...deliveryDetails,
                ...(data.name.trim() ? { name: data.name.trim() } : {}),
                ...(data.phone.trim() ? { phone: data.phone.trim() } : {}),
            },
        } : {
            id: editingId,
            payload: addressPayload,
        });
    };

    const clearStreetWhenWardChanges = (nextWardId?: string) => {
        const currentWardId = getValues("location")?.ward?.location_id;
        if (currentWardId && currentWardId !== nextWardId) {
            setValue("address", "", {
                shouldDirty: true,
                shouldTouch: true,
                shouldValidate: true,
            });
        }
    };

    async function updateDeliveryLocation({ coordinates, suggestion, fromDrag }: {
        coordinates?: DeliveryCoordinates;
        suggestion?: AddressSuggestion;
        fromDrag?: boolean;
    }) {
        const requestId = ++reverseRequestRef.current;
        setManualGeocodeLocation(null);
        setIsReverseGeocoding(true);

        if (suggestion) {
            setValue("address", suggestion.street, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
            setValue("location", {}, { shouldDirty: true });
            setValue("mapCoordinates", {}, { shouldDirty: true });
            setHasDeliveryPin(false);
            setHasAutocompletePin(false);
        } else if (fromDrag) {
            setHasDeliveryPin(true);
            setCurrentLocationError(null);
        }

        try {
            const completionUrl = suggestion?.completionUrl;
            const position = coordinates ?? (suggestion && completionUrl && await queryClient.fetchQuery<DeliveryCoordinates>({
                queryKey: ["delivery-address-position", completionUrl, suggestion.street],
                queryFn: async ({ signal }) => {
                    const response = await fetch("/api/locations/autocomplete", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ completionUrl, street: suggestion.street }),
                        signal,
                    });
                    if (!response.ok) throw new Error("Address position not found");
                    return (await response.json()).data;
                },
                staleTime: 60_000,
                gcTime: 60_000,
                retry: false,
            }));
            if (requestId !== reverseRequestRef.current) return;
            if (!position) {
                toast.error(addressCopy("addressAutocompletePinUnavailable"));
                return;
            }

            setValue("mapCoordinates", position, { shouldDirty: true });
            if (suggestion) {
                setHasDeliveryPin(true);
                setHasAutocompletePin(true);
                setCurrentLocationError(null);
            }

            const response = await fetch(`/api/locations/reverse?lat=${position.lat}&lng=${position.lng}`);
            const result = await response.json() as {
                success?: boolean;
                data?: { province?: Location; district?: Location; ward?: Location; wardName?: string };
            };
            if (requestId !== reverseRequestRef.current) return;
            const { province, district, ward, wardName } = result.success ? result.data ?? {} : {};
            if (suggestion) {
                // A suggested pin needs a carrier location before it can be saved.
                const matchedProvince = province?.location_id && province.location_id !== "0" ? province : undefined;
                const matchedWard = ward?.location_id && ward.location_id !== "0" ? ward : undefined;
                if (matchedProvince && matchedWard) {
                    setValue("location", { province: matchedProvince, district, ward: matchedWard }, { shouldDirty: true, shouldValidate: true });
                } else {
                    setValue("location", { province: matchedProvince }, { shouldDirty: true });
                }
            } else if (province && district && (ward || wardName)) {
                const matchedWard = ward || {
                    location_id: "0",
                    name: wardName ?? "",
                    parent_id: district.location_id,
                    level: 2,
                };
                clearStreetWhenWardChanges(matchedWard.location_id);
                setValue("location", { province, district, ward: matchedWard }, { shouldDirty: true });
            } else {
                clearStreetWhenWardChanges(undefined);
                setValue("location", {}, { shouldDirty: true });
            }
        } catch {
            if (requestId === reverseRequestRef.current) {
                const pin = getValues("mapCoordinates");
                if (!suggestion || pin.lat == null || pin.lng == null) toast.error(addressCopy("addressAutocompletePinUnavailable"));
            }
        } finally {
            if (requestId === reverseRequestRef.current) setIsReverseGeocoding(false);
        }
    }

    const handleEdit = (address: Address) => {
        setEditingId(address.id);
        reset(getAddressFormValues(address));

        setHasDeliveryPin(
            address.latitude != null && address.longitude != null
        );

        setView("form");
    };

    const handleSelect = (address: Address) => {
        onSelectAddress?.(address);
        handleDialogChange(false);
    };

    const handleDelete = (address: Address) => {
        const confirmed = window.confirm(
            `Xóa địa chỉ của ${address.name}?`
        );

        if (confirmed) {
            deleteMutation.mutate(address.id);
        }
    };

    const locationError =
        typeof errors.location?.message === "string"
            ? errors.location.message
            : undefined;

    const addressType = watch("addressType");
    const location = watch("location");
    const coordinates = watch("mapCoordinates");
    const isResolvingLocation = geocodeQuery.isFetching || isReverseGeocoding;
    const isLocationBusy = showMap && (isResolvingLocation || isRequestingCurrentLocation);
    const needsDeliveryPin = showMap && !hasDeliveryPin;
    const MapSizeIcon = isMapExpanded ? Minimize2 : Maximize2;

    const contactFields = (
        <div className={cn(showMap ? "space-y-4" : "space-y-2.5", quickEdit && "hidden md:block")}>
            <FormRow icon={UserRound} error={errors.name?.message}>
                <Input
                    autoComplete="chrome-off"
                    autoCorrect="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    placeholder={showMap ? "Họ và tên" : t("fullName")}
                    aria-label={t("fullName")}
                    aria-invalid={Boolean(errors.name)}
                    {...register("name")}
                    className={addressInputClass}
                />
            </FormRow>
            <FormRow icon={Phone} error={errors.phone?.message}>
                <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="chrome-off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    placeholder={showMap ? "Số điện thoại" : t("phone")}
                    aria-label={t("phone")}
                    aria-invalid={Boolean(errors.phone)}
                    {...register("phone")}
                    className={addressInputClass}
                />
            </FormRow>
        </div>
    );

    const areaField = (
        <FormRow icon={MapPin} error={locationError}>
            <AddressCascader
                value={location}
                onChange={(value) => {
                    const currentLocation = getValues("location");
                    const keepDistrict = !showMap && value.ward &&
                        value.ward.location_id === currentLocation.ward?.location_id;
                    if (showMap) clearStreetWhenWardChanges(value.ward?.location_id);
                    setValue("location", keepDistrict ? { ...value, district: currentLocation.district } : value, {
                        shouldDirty: true,
                        shouldValidate: true,
                    });
                    if (!showMap) return;

                    const retainSuggestedPin = hasAutocompletePin && !currentLocation.ward && !!value.ward;
                    reverseRequestRef.current += 1;
                    setIsReverseGeocoding(false);
                    if (retainSuggestedPin) return;
                    setHasAutocompletePin(false);
                    setHasDeliveryPin(false);
                    setValue("mapCoordinates", {}, { shouldDirty: true });
                    setManualGeocodeLocation(value.province?.name && value.ward?.name
                        ? { provinceName: value.province.name, wardName: value.ward.name }
                        : null);
                }}
            />
        </FormRow>
    );

    return (
        <Dialog
            open={isOpen}
            onOpenChange={handleDialogChange}
        >
            <DialogContent
                portalClassName="relative z-[70]"
                overlayClassName="bg-black/50 backdrop-blur-none"
                closeButtonClassName={cn(
                    "top-3 right-3 z-40 size-9 rounded-full text-foreground",
                    view === "form" && "md:border md:border-border/80 md:bg-white md:shadow-md md:hover:bg-neutral-50"
                )}
                className={cn(
                    "flex flex-col gap-0 overflow-hidden bg-white p-0 shadow-2xl ring-0 transition-all duration-300",
                    showMap ? [
                        "h-dvh max-h-none w-full max-w-none rounded-none border-0",
                        "sm:h-[92dvh] sm:max-h-[820px] sm:w-[calc(100%-24px)] sm:max-w-[560px] sm:rounded-[16px] sm:border sm:border-border/80 md:max-w-[860px]",
                        view === "form" && "md:h-[min(92dvh,820px)] md:max-h-none md:max-w-[1120px]",
                        quickEdit && !isMapExpanded && "sm:h-[min(90dvh,580px)] md:h-[min(92dvh,820px)]",
                        isMapExpanded && "sm:h-[96dvh] sm:max-h-none sm:max-w-[1120px] md:max-w-[1120px]",
                    ] : "max-h-[calc(100dvh-1.5rem)] w-full max-w-[calc(100%-1.5rem)] rounded-sm sm:max-w-md"
                )}
            >
                {view === "list" ? (
                    <div className="flex min-h-0 flex-1 flex-col bg-white">
                        <DialogHeader className="shrink-0 border-b border-border/70 bg-white px-4 py-3.5 sm:px-6 sm:py-4">
                            <div className="flex items-center justify-between pr-8">
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <div
                                        className="
                      flex h-8 w-8 shrink-0 items-center
                      justify-center rounded-full
                      bg-primary/10 text-primary
                    "
                                    >
                                        <MapPin className="h-4 w-4" />
                                    </div>

                                    <DialogTitle className="m-0 font-sans text-[17px] leading-none font-semibold text-foreground">
                                        Sổ địa chỉ
                                    </DialogTitle>

                                    {!isLoading && addresses.length > 0 && (
                                        <span
                                            className="
                        rounded-full bg-secondary px-2.5 py-0.5
                        text-xs font-semibold text-muted-foreground
                      "
                                        >
                                            {addresses.length}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <DialogDescription className="sr-only">
                                Chọn, thêm hoặc chỉnh sửa địa chỉ giao hàng.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="flex-1 overflow-y-auto bg-white p-4 sm:p-6">
                            {isLoading ? (
                                <div className="space-y-3">
                                    {[0, 1, 2].map((item) => (
                                        <div
                                            key={item}
                                            className="
                        h-[120px] animate-pulse rounded-[14px]
                        bg-secondary/40 border-0
                      "
                                        />
                                    ))}
                                </div>
                            ) : isError ? (
                                <div className="flex min-h-[280px] flex-col items-center justify-center px-6 text-center">
                                    <div
                                        className="
                      mb-4 flex h-12 w-12 items-center
                      justify-center rounded-full
                      bg-destructive/10 text-destructive
                    "
                                    >
                                        <CircleAlert className="h-5 w-5" />
                                    </div>

                                    <p className="font-medium">
                                        Không tải được địa chỉ
                                    </p>

                                    <Button
                                        type="button"
                                        variant="ghost"
                                        className="mt-2 rounded-full text-primary"
                                        onClick={() => refetch()}
                                    >
                                        <RefreshCcw className="mr-2 h-4 w-4" />
                                        Thử lại
                                    </Button>
                                </div>
                            ) : addresses.length > 0 ? (
                                (() => {
                                    const defaultAddressId = addresses.find((a) => a.isDefault)?.id || addresses[0]?.id || null;
                                    const effectiveSelectedId = selectedAddressId && addresses.some((a) => a.id === selectedAddressId)
                                        ? selectedAddressId
                                        : defaultAddressId;

                                    return (
                                        <div className="space-y-3">
                                            {addresses.map((address) => {
                                                const isSelected = address.id === effectiveSelectedId;
                                                return (
                                                    <div
                                                        key={address.id}
                                                        className={cn(
                                                            "relative overflow-hidden rounded-[14px] border transition-colors duration-200",
                                                            isSelected
                                                                ? "border-primary/35 bg-primary/[0.03]"
                                                                : "border-border/80 bg-white hover:border-border hover:bg-muted/30"
                                                        )}
                                                    >
                                                        <button
                                                            type="button"
                                                            className="w-full flex items-start gap-3.5 p-4 pr-[110px] sm:pr-[190px] text-left outline-none transition-colors cursor-pointer"
                                                            onClick={() => handleSelect(address)}
                                                        >
                                                            {/* Selected radio indicator */}
                                                            <div className="mt-0.5 shrink-0">
                                                                <div
                                                                    className={cn(
                                                                        "w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all",
                                                                        isSelected
                                                                            ? "border-primary bg-primary"
                                                                            : "border-border/60 bg-background"
                                                                    )}
                                                                >
                                                                    {isSelected && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
                                                                </div>
                                                            </div>

                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                                    <span className="font-bold text-foreground text-[15px]">
                                                                        {address.name}
                                                                    </span>

                                                                    <span className="text-xs font-medium text-muted-foreground">
                                                                        {formatPhone(address.phone)}
                                                                    </span>
                                                                </div>

                                                                <div className="mt-1 text-sm leading-relaxed">
                                                                    <p className="font-medium text-foreground text-[14px]">
                                                                        {address.address}
                                                                    </p>
                                                                    <p className="text-xs text-muted-foreground mt-0.5">
                                                                        {Array.from(
                                                                            new Set(
                                                                                [address.wardName, address.districtName, address.provinceName]
                                                                                    .map((part) => part?.trim())
                                                                                    .filter(Boolean)
                                                                            )
                                                                        ).join(", ")}
                                                                    </p>
                                                                </div>

                                                                <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                                                                    {isSelected && (
                                                                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 text-[11px] font-bold text-primary">
                                                                            <Check className="h-3 w-3" strokeWidth={3} />
                                                                            Đang chọn
                                                                        </span>
                                                                    )}
                                                                    {address.isDefault && (
                                                                        <span className="inline-flex items-center gap-1 rounded-full bg-muted/60 border border-border/40 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                                                                            <Star className="h-3 w-3 fill-muted-foreground/30" />
                                                                            Mặc định
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </button>

                                                        <div className="absolute top-3 right-3 flex items-center gap-1 z-10">
                                                            {!address.isDefault && (
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    title="Đặt làm mặc định"
                                                                    disabled={setDefaultMutation.isPending}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setDefaultMutation.mutate(address.id);
                                                                    }}
                                                                    className="h-8 px-2.5 rounded-[8px] text-xs font-medium text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors border-0 flex items-center justify-center"
                                                                >
                                                                    <Star className="h-3.5 w-3.5 sm:mr-1" />
                                                                    <span className="hidden sm:inline">Mặc định</span>
                                                                </Button>
                                                            )}

                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                title="Chỉnh sửa"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleEdit(address);
                                                                }}
                                                                className="h-8 px-2.5 rounded-[8px] text-xs font-medium text-foreground/80 hover:bg-muted hover:text-primary transition-colors border-0 flex items-center justify-center"
                                                            >
                                                                <Pencil className="h-3.5 w-3.5 sm:mr-1" />
                                                                <span className="hidden sm:inline">Sửa</span>
                                                            </Button>

                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                title="Xóa"
                                                                disabled={deleteMutation.isPending}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleDelete(address);
                                                                }}
                                                                className="h-8 px-2.5 rounded-[8px] text-xs font-medium text-destructive/80 hover:text-destructive hover:bg-destructive/10 transition-colors border-0 flex items-center justify-center"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5 sm:mr-1 shrink-0" />
                                                                <span className="hidden sm:inline">Xóa</span>
                                                            </Button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                })()
                            ) : (
                                <div className="flex min-h-[280px] flex-col items-center justify-center px-6 text-center">
                                    <div
                                        className="
                      mb-4 flex h-14 w-14 items-center
                      justify-center rounded-full
                      bg-secondary text-muted-foreground
                    "
                                    >
                                        <MapPin className="h-6 w-6" />
                                    </div>

                                    <p className="font-semibold text-foreground">
                                        Chưa có địa chỉ
                                    </p>

                                    <p className="mt-1 text-sm text-muted-foreground">
                                        Thêm địa chỉ để thanh toán nhanh hơn.
                                    </p>
                                </div>
                            )}
                        </div>

                        <div
                            className="
                flex shrink-0 items-center justify-end border-t border-border/70
                bg-white p-4 sm:p-6
              "
                            style={{
                                paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom, 0px))",
                            }}
                        >
                            <Button
                                type="button"
                                variant="outline"
                                className="
                  h-11 w-full rounded-[12px] border border-primary/25
                  bg-primary/[0.06] px-5 text-sm font-semibold text-primary shadow-none
                  hover:border-primary/40 hover:bg-primary/[0.11] hover:text-primary hover:shadow-none
                  active:scale-[0.99] transition-all sm:w-auto sm:min-w-[180px]
                "
                                onClick={() => {
                                    resetForm();
                                    setView("form");
                                }}
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Thêm địa chỉ
                            </Button>
                        </div>
                    </div>
                ) : (
                    <form
                        noValidate
                        autoComplete="off"
                        onSubmit={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleSubmit(onSubmit)(e);
                        }}
                        className={cn(
                            "flex min-h-0 flex-1 flex-col bg-white",
                            showMap && "md:grid md:grid-cols-[420px_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)_auto]"
                        )}
                    >
                        {/* Header (top on mobile, top-left of split pane on desktop) */}
                        <DialogHeader className={cn(
                            "shrink-0 border-b border-border/70 bg-white px-4 py-3.5",
                            showMap && "md:col-start-1 md:row-start-1 md:border-r md:border-border/80 md:px-6 md:py-4"
                        )}>
                            <div className="grid grid-cols-[40px_1fr_40px] items-center">
                                {!quickEdit && addresses.length > 0 ? (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 rounded-full bg-secondary/60 hover:bg-secondary text-foreground p-0"
                                        onClick={handleBack}
                                        aria-label="Trở lại"
                                    >
                                        <ChevronLeft className="h-5 w-5" />
                                    </Button>
                                ) : (
                                    <div />
                                )}

                                <DialogTitle className={cn(
                                    "m-0 font-sans text-center text-[17px] leading-none font-semibold text-foreground",
                                    showMap && "md:text-left"
                                )}>
                                    {draft ? t("addressAutocompleteLabel") : quickEdit ? t("quickEditAddressTitle") : editingId ? "Sửa địa chỉ" : "Địa chỉ mới"}
                                </DialogTitle>

                                <div />
                            </div>
                            <DialogDescription className="sr-only">
                                Chọn, thêm hoặc chỉnh sửa địa chỉ giao hàng.
                            </DialogDescription>
                        </DialogHeader>

                        {/* Left Column: Solid White Form Fields */}
                        <div
                            className={cn(
                                "overflow-y-auto bg-white p-4",
                                showMap ? [
                                    "shrink-0 space-y-4 md:col-start-1 md:row-start-2 md:min-h-0 md:border-r md:border-border/80 md:p-6",
                                    isMapExpanded ? "hidden md:block" : "max-h-[48dvh] md:max-h-none",
                                ] : "min-h-0 flex-1 space-y-2.5"
                            )}
                        >
                            {showMap ? (
                                <>
                                    {contactFields}
                                    <Controller control={form.control} name="address" render={({ field }) => (
                                        <DeliveryAddressAutocomplete id={streetId} name={field.name} value={field.value} inputRef={field.ref}
                                            error={errors.address?.message} onBlur={field.onBlur}
                                            area={[location?.ward?.name, location?.province?.name].filter(Boolean).join(", ").slice(0, 160)}
                                            onChange={(value) => {
                                                field.onChange(value);
                                                if (!value.trim() && (hasAutocompletePin || isReverseGeocoding)) {
                                                    reverseRequestRef.current += 1;
                                                    setIsReverseGeocoding(false);
                                                    setHasAutocompletePin(false);
                                                    setHasDeliveryPin(false);
                                                    setValue("mapCoordinates", {}, { shouldDirty: true });
                                                }
                                            }}
                                            onSelect={(suggestion) => void updateDeliveryLocation({ coordinates: suggestion.coordinates, suggestion })} />
                                    )} />
                                    {areaField}
                                    {hasAutocompletePin && !location?.ward && !isResolvingLocation && (
                                        <p role="status" className="px-1 text-xs text-muted-foreground">{addressCopy("addressAutocompleteChooseArea")}</p>
                                    )}
                                </>
                            ) : (
                                <>
                                    {areaField}
                                    <FormRow icon={Home} error={errors.address?.message}>
                                        <Input
                                            id={streetId}
                                            type="text"
                                            autoComplete="off"
                                            placeholder={t("streetAddress")}
                                            aria-label={t("streetAddress")}
                                            aria-invalid={Boolean(errors.address)}
                                            {...register("address")}
                                            className={addressInputClass}
                                        />
                                    </FormRow>
                                    {contactFields}
                                </>
                            )}

                            {/* Address type */}
                            {showMap && !quickEdit && <div className="grid grid-cols-2 gap-1 rounded-[12px] border border-border/90 bg-muted/40 p-1">
                                <button
                                    type="button"
                                    aria-pressed={addressType === "home"}
                                    onClick={() =>
                                        setValue("addressType", "home", {
                                            shouldDirty: true,
                                        })
                                    }
                                    className={cn(
                                        "flex h-10 items-center justify-center gap-2 rounded-[9px] text-sm font-medium transition-all border-0",
                                        addressType === "home"
                                            ? "bg-white text-primary shadow-sm"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    <Home className="h-4 w-4" />
                                    Nhà
                                </button>

                                <button
                                    type="button"
                                    aria-pressed={addressType === "office"}
                                    onClick={() =>
                                        setValue("addressType", "office", {
                                            shouldDirty: true,
                                        })
                                    }
                                    className={cn(
                                        "flex h-10 items-center justify-center gap-2 rounded-[9px] text-sm font-medium transition-all border-0",
                                        addressType === "office"
                                            ? "bg-white text-primary shadow-sm"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    <Building2 className="h-4 w-4" />
                                    Văn phòng
                                </button>
                            </div>}
                        </div>

                        {/* Right Column: Full-Bleed Map (spans full height on desktop; clipped to 16px corners by parent overflow-hidden) */}
                        {showMap && (
                            <div className="flex min-h-[240px] flex-1 flex-col overflow-hidden border-t border-border/70 bg-white md:col-start-2 md:row-span-3 md:row-start-1 md:h-full md:min-h-0 md:border-t-0">
                                <div className="flex min-h-10 shrink-0 items-center justify-end border-b border-border/60 bg-white px-2 md:hidden">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        aria-expanded={isMapExpanded}
                                        aria-controls={mapId}
                                        onClick={() => setIsMapExpanded(!isMapExpanded)}
                                        className="min-h-10 shrink-0 gap-1.5 rounded-[8px] px-2.5 text-xs font-semibold text-primary"
                                    >
                                        <MapSizeIcon className="size-4" aria-hidden="true" />
                                        {t(isMapExpanded ? "collapseMap" : "expandMap")}
                                    </Button>
                                </div>
                                <div id={mapId} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                                    <LocationMap
                                        autoLocate={false}
                                        initialLat={coordinates.lat}
                                        initialLng={coordinates.lng}
                                        onCurrentLocationLoadingChange={setIsRequestingCurrentLocation}
                                        onCurrentLocationResolved={(lat, lng) => {
                                            setValue(
                                                "mapCoordinates",
                                                { lat, lng },
                                                { shouldDirty: true, shouldValidate: true }
                                            );
                                            setCurrentLocationError(null);
                                            setHasDeliveryPin(true);
                                        }}
                                        onCurrentLocationError={(message) => {
                                            setCurrentLocationError(message);
                                        }}
                                        onLocationChange={(lat, lng, source) => void updateDeliveryLocation({ coordinates: { lat, lng }, fromDrag: source === "drag" })}
                                        className="relative h-full w-full flex-1 min-h-[220px] rounded-none"
                                    />

                                    {!isLocationBusy && !hasDeliveryPin && (
                                        <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-[10px] border border-border/80 bg-white/95 px-2.5 py-1 text-xs font-medium text-muted-foreground shadow-sm">
                                            {coordinates.lat != null && coordinates.lng != null
                                                ? "Vị trí ước tính"
                                                : "Chưa có vị trí giao hàng"}
                                        </div>
                                    )}

                                    {isLocationBusy && (
                                        <div
                                            role="status"
                                            className="pointer-events-none absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border/80 bg-white px-3.5 py-1.5 text-xs font-medium text-foreground shadow-[0_4px_16px_rgba(0,0,0,0.12)]"
                                        >
                                            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                                            <span className="whitespace-nowrap">
                                                {isRequestingCurrentLocation
                                                    ? "Đang lấy vị trí hiện tại…"
                                                    : geocodeQuery.isFetching
                                                        ? "Đang định vị trên bản đồ…"
                                                        : "Đang nhận diện địa chỉ…"}
                                            </span>
                                        </div>
                                    )}

                                    {!isLocationBusy && currentLocationError && (
                                        <div role="status" className="pointer-events-none absolute inset-x-3 top-14 z-30 rounded-[12px] border border-destructive/30 bg-white px-3.5 py-2 text-xs font-medium text-destructive shadow-md">
                                            {currentLocationError}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Footer (bottom on mobile, bottom-left of split pane on desktop with 24px padding) */}
                        <div className={cn(
                            "shrink-0 border-t border-border/70 bg-white p-4",
                            showMap && "md:col-start-1 md:row-start-3 md:border-r md:border-border/80 md:p-6"
                        )}>
                            {isMapExpanded && (
                                <Button
                                    type="button"
                                    onClick={(event) => {
                                        event.preventDefault();
                                        setIsMapExpanded(false);
                                    }}
                                    className="h-11 w-full rounded-[12px] shadow-none hover:shadow-none md:hidden"
                                >
                                    {t("finishAdjustingMap")}
                                </Button>
                            )}
                            <Button
                                type="submit"
                                onClick={(e) => e.stopPropagation()}
                                className={cn(
                                    "h-11 min-w-0 w-full rounded-[12px] border-0 px-4 bg-primary text-primary-foreground font-semibold text-sm shadow-none hover:bg-primary-hover hover:shadow-none active:scale-[0.99] transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none",
                                    isMapExpanded && "hidden md:inline-flex"
                                )}
                                disabled={saveMutation.isPending || isLocationBusy || needsDeliveryPin}
                            >
                                {saveMutation.isPending || isLocationBusy ? (
                                    <Loader2 className="mr-2 h-4 w-4 shrink-0 animate-spin" />
                                ) : needsDeliveryPin ? (
                                    <MapPin className="mr-2 h-4 w-4 shrink-0" />
                                ) : (
                                    <Check className="mr-2 h-4 w-4 shrink-0" />
                                )}

                                <span className="truncate">
                                    {isLocationBusy
                                        ? isRequestingCurrentLocation
                                            ? "Đang lấy vị trí hiện tại…"
                                            : geocodeQuery.isFetching
                                                ? "Đang định vị địa chỉ…"
                                                : "Đang cập nhật vị trí…"
                                        : needsDeliveryPin
                                            ? "Chọn vị trí giao hàng"
                                            : draft
                                                ? t("confirmDeliveryAddress")
                                                : editingId
                                                    ? "Lưu thay đổi"
                                                    : "Xác nhận địa chỉ"}
                                </span>
                            </Button>
                        </div>
                    </form>
                )}
            </DialogContent>
        </Dialog>
    );
}
