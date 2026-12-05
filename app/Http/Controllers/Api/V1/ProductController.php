<?php
namespace App\Http\Controllers\Api\V1;
use App\Http\Controllers\Controller;
use App\Http\Resources\ProductResource;
use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
class ProductController extends Controller
{
    private function catalogQuery()
    {
        return Product::query()->with(['category:id,name','unit:id,name,code','prices'=>fn($q)=>$q->where('valid_from','<=',today())->where(fn($w)=>$w->whereNull('valid_until')->orWhere('valid_until','>=',today()))->orderByDesc('valid_from')]);
    }
    public function index(Request $request)
    {
        $query=$this->catalogQuery()->when($request->filled('search'),function($q) use ($request){
            $term='%'.$request->string('search')->trim().'%';
            $q->where(fn($w)=>$w->where('name','like',$term)->orWhere('sku','like',$term));
        })->when($request->filled('status'),fn($q)=>$q->where('status',$request->string('status')))
          ->when($request->filled('product_type'),fn($q)=>$q->where('product_type',$request->string('product_type')));
        return ProductResource::collection($query->orderBy('name')->paginate(min((int)$request->input('per_page',20),100)));
    }
    public function store(Request $request)
    {
        $data=$request->validate([
            'sku'=>['required','string','max:50','unique:products,sku'],'name'=>['required','string','max:160'],
            'category_id'=>['nullable','integer','exists:product_categories,id'],'unit_id'=>['required','integer','exists:units,id'],
            'product_type'=>['sometimes','in:water,jar,service,other'],'hsn_code'=>['nullable','string','max:12'],
            'description'=>['nullable','string'],'track_inventory'=>['sometimes','boolean'],'is_returnable'=>['sometimes','boolean'],
            'status'=>['sometimes','in:active,inactive'],'selling_price'=>['nullable','numeric','min:0'],
            'is_tax_inclusive'=>['sometimes','boolean'],
        ]);
        $product=DB::transaction(function() use ($data){
            $price=$data['selling_price']??null; $taxInclusive=$data['is_tax_inclusive']??false;
            unset($data['selling_price'],$data['is_tax_inclusive']);
            $product=Product::create($data);
            if($price!==null) $product->prices()->create(['price'=>$price,'valid_from'=>today(),'is_tax_inclusive'=>$taxInclusive]);
            return $this->catalogQuery()->findOrFail($product->id);
        });
        return (new ProductResource($product))->response()->setStatusCode(201);
    }
    public function show(Product $product): ProductResource
    {
        return new ProductResource($this->catalogQuery()->findOrFail($product->id));
    }
    public function update(Request $request, Product $product): ProductResource
    {
        $data=$request->validate([
            'sku'=>['sometimes','required','string','max:50','unique:products,sku,'.$product->id],
            'name'=>['sometimes','required','string','max:160'],'category_id'=>['nullable','integer','exists:product_categories,id'],
            'unit_id'=>['sometimes','required','integer','exists:units,id'],'product_type'=>['sometimes','in:water,jar,service,other'],
            'hsn_code'=>['nullable','string','max:12'],'description'=>['nullable','string'],
            'track_inventory'=>['sometimes','boolean'],'is_returnable'=>['sometimes','boolean'],'status'=>['sometimes','in:active,inactive'],
            'selling_price'=>['sometimes','numeric','min:0'],'is_tax_inclusive'=>['sometimes','boolean'],
        ]);
        DB::transaction(function() use ($data,$product){
            if(array_key_exists('selling_price',$data)){
                $price=$data['selling_price'];$taxInclusive=$data['is_tax_inclusive']??false;
                unset($data['selling_price'],$data['is_tax_inclusive']);
                $today=today();
                $product->prices()->whereNull('valid_until')->whereDate('valid_from','<',$today)->update(['valid_until'=>$today->copy()->subDay()]);
                $product->prices()->updateOrCreate(['valid_from'=>$today->toDateString()],['price'=>$price,'valid_until'=>null,'is_tax_inclusive'=>$taxInclusive]);
            } else unset($data['is_tax_inclusive']);
            $product->update($data);
        });
        return new ProductResource($this->catalogQuery()->findOrFail($product->id));
    }
}