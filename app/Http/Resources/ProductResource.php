<?php
namespace App\Http\Resources;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
class ProductResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $activePrice=$this->prices->first();
        return [
            'id'=>$this->id,'sku'=>$this->sku,'name'=>$this->name,'product_type'=>$this->product_type,
            'category'=>$this->whenLoaded('category',fn()=>['id'=>$this->category?->id,'name'=>$this->category?->name]),
            'unit'=>$this->whenLoaded('unit',fn()=>['id'=>$this->unit?->id,'name'=>$this->unit?->name,'code'=>$this->unit?->code]),
            'hsn_code'=>$this->hsn_code,'description'=>$this->description,
            'track_inventory'=>$this->track_inventory,'is_returnable'=>$this->is_returnable,
            'status'=>$this->status,'selling_price'=>$activePrice?->price,
            'price_is_tax_inclusive'=>$activePrice?->is_tax_inclusive,
        ];
    }
}